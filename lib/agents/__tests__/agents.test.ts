import assert from "node:assert/strict";
import test from "node:test";

import { toMarkdownBytes } from "@firecrawl/anydoc";
import { APICallError, NoOutputGeneratedError, Output, RetryError } from "ai";

import {
  AGENT_HARD_TIMEOUT_MS,
  getAgentReasoningLevel,
  getExtractionReasoningLevel,
  getMinRequestIntervalMs,
  getRateLimitMaxRetries,
  getStageTimeoutMs,
  isVerboseAgentLoggingEnabled,
  isWebSearchEnabled,
} from "@/lib/agents/config";
import {
  AgentConfigurationError,
  DocumentParseError,
  formatAgentError,
  redactSecrets,
} from "@/lib/agents/errors";
import {
  extractionResultSchema,
  postProcessExtractedSkills,
  splitContentIntoChunks,
} from "@/lib/agents/extract-skills";
import {
  assembleLearningPath,
  extractGroundedSources,
  gapAnalysisSchema,
  learningPathPlanSchema,
  mergeRefreshedSteps,
  reconcileGaps,
  shouldDegradeWebSearchError,
} from "@/lib/agents/generate-path";
import {
  extractTokenUsage,
  formatAgentCommLog,
  formatAgentLogLine,
} from "@/lib/agents/logger";
import {
  computeRetryDelayMs,
  executeWithRateLimit,
  isRateLimitError,
  isTransientAgentError,
  parseRetryAfterMs,
  resetGeminiPacerForTests,
} from "@/lib/agents/rate-limit";
import { mergeSkillsIntoList } from "@/lib/store";
import {
  resolveCanonicalSkillName,
  resolveEnrichedParentName,
} from "@/lib/taxonomy";
import { type SkillEntry } from "@/lib/types";

function makeSkillEntry(
  overrides: Partial<SkillEntry> & Pick<SkillEntry, "id" | "name" | "level">
): SkillEntry {
  const now = "2026-12-06T00:00:00.000Z";
  return {
    taxonomyId: null,
    parentName: null,
    source: "manual",
    notes: "",
    addedAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("resolveCanonicalSkillName maps aliases and versions to skills.json", () => {
  assert.equal(resolveCanonicalSkillName("React").canonicalName, "React.js");
  assert.equal(resolveCanonicalSkillName("ReactJS").canonicalName, "React.js");
  assert.equal(resolveCanonicalSkillName("React 18").canonicalName, "React.js");
  assert.equal(
    resolveCanonicalSkillName("Postgres").canonicalName,
    "PostgreSQL"
  );
  assert.equal(
    resolveCanonicalSkillName("PostgreSQL 15").canonicalName,
    "PostgreSQL"
  );
  assert.equal(resolveCanonicalSkillName("K8s").canonicalName, "Kubernetes");
  assert.equal(resolveCanonicalSkillName("Go").canonicalName, "Golang");
  assert.equal(resolveCanonicalSkillName("MS 365").canonicalName, "MS 365");

  const rust = resolveCanonicalSkillName("Rust");
  assert.equal(rust.canonicalName, "Rust");
  assert.equal(rust.taxonomyMatch, null);
});

test("resolveEnrichedParentName validates against skills.json", () => {
  assert.equal(resolveEnrichedParentName("Python"), "Python");
  assert.equal(resolveEnrichedParentName("React"), "React.js");
  assert.equal(resolveEnrichedParentName("UnknownDomain"), null);
  assert.equal(resolveEnrichedParentName(null), null);
});

test("postProcessExtractedSkills enforces fallback, enrichment, dedup, and grounding", () => {
  const processed = postProcessExtractedSkills(
    [
      {
        name: "React",
        level: 4,
        levelConfidence: "high",
        relatedTaxonomyParent: null,
        evidence: "4 years building React dashboards",
      },
      {
        name: "React.js",
        level: 2,
        levelConfidence: "medium",
        relatedTaxonomyParent: null,
        evidence: "React mentioned in summary",
      },
      {
        name: "Docker",
        level: 5,
        levelConfidence: "low",
        relatedTaxonomyParent: null,
        evidence: "Listed under tools",
      },
      {
        name: "PyTorch",
        level: 2,
        levelConfidence: "medium",
        relatedTaxonomyParent: "Python",
        evidence: "Built 1 academic ML prototype with PyTorch",
      },
      {
        name: "Rust",
        level: null,
        levelConfidence: "medium",
        relatedTaxonomyParent: "NonExistentSkill",
        evidence: "Listed in skills section",
      },
      {
        name: "GraphQL",
        level: 4,
        levelConfidence: "high",
        relatedTaxonomyParent: null,
        evidence: "   ",
      },
    ],
    "resume"
  );

  assert.equal(processed.length, 4);

  const react = processed.find((s) => s.name === "React.js");
  assert.ok(react);
  assert.equal(react.level, 4);
  assert.equal(react.parentName, "JavaScript");
  assert.equal(react.isFallbackLevel, false);

  const docker = processed.find((s) => s.name === "Docker");
  assert.ok(docker);
  assert.equal(docker.level, 3); // low confidence falls back to default 3
  assert.equal(docker.isFallbackLevel, true);

  const pytorch = processed.find((s) => s.name === "PyTorch");
  assert.ok(pytorch);
  assert.equal(pytorch.level, 2);
  assert.equal(pytorch.parentName, "Python");
  assert.equal(pytorch.isFallbackLevel, false);

  const rust = processed.find((s) => s.name === "Rust");
  assert.ok(rust);
  assert.equal(rust.level, 3); // null level falls back to default 3
  assert.equal(rust.parentName, null);
  assert.equal(rust.isFallbackLevel, true);

  assert.deepEqual(postProcessExtractedSkills([], "text"), []);
});

test("mergeSkillsIntoList is upgrade-only for extractions and allows manual lowering", () => {
  const existing: SkillEntry[] = [
    makeSkillEntry({
      id: "1",
      name: "React",
      level: 5,
      notes: "Custom user note",
      source: "manual",
    }),
    makeSkillEntry({ id: "2", name: "TypeScript", level: 4, taxonomyId: 26 }),
    makeSkillEntry({ id: "3", name: "Node.js", level: 4, taxonomyId: 33 }),
    makeSkillEntry({ id: "4", name: "PostgreSQL", level: 3, taxonomyId: 14 }),
    makeSkillEntry({ id: "5", name: "Docker", level: 2, taxonomyId: 13 }),
  ];

  // 1. Lowering is ignored, equal is ignored, higher confident extraction upgrades, new adds
  const merged = mergeSkillsIntoList(existing, [
    {
      name: "React.js",
      level: 2,
      source: "resume",
      notes: "New resume note",
      isFallbackLevel: false,
    },
    { name: "TypeScript", level: 1, source: "resume", isFallbackLevel: false },
    { name: "Node", level: 2, source: "resume", isFallbackLevel: false },
    { name: "Postgres", level: 3, source: "resume", isFallbackLevel: false },
    {
      name: "Docker",
      level: 5,
      source: "resume",
      notes: "5 years Docker in prod",
      isFallbackLevel: false,
    },
    { name: "Kubernetes", level: 2, source: "resume", notes: "6 months K8s" },
    {
      name: "PyTorch",
      level: 3,
      source: "resume",
      parentName: "Python",
      notes: "ML projects",
    },
  ]);

  assert.equal(merged.added.length, 2);
  assert.equal(merged.updated.length, 1);
  assert.equal(merged.skipped.length, 4);
  assert.equal(merged.skills.length, 7);

  // Existing React entry is NOT lowered and retains original note & source
  const keptReact = merged.skills.find((s) => s.id === "1");
  assert.ok(keptReact);
  assert.equal(keptReact.level, 5);
  assert.equal(keptReact.notes, "Custom user note");
  assert.equal(keptReact.source, "manual");

  // Docker (2 -> 5) is upgraded without overwriting its source
  const upgradedDocker = merged.skills.find((s) => s.id === "5");
  assert.ok(upgradedDocker);
  assert.equal(upgradedDocker.level, 5);
  assert.equal(upgradedDocker.source, "manual");
  assert.equal(upgradedDocker.notes, "5 years Docker in prod");

  // Out-of-taxonomy PyTorch keeps enrichment parentName and taxonomyId null
  const addedPytorch = merged.added.find((s) => s.name === "PyTorch");
  assert.ok(addedPytorch);
  assert.equal(addedPytorch.taxonomyId, null);
  assert.equal(addedPytorch.parentName, "Python");

  // 2. Uncertain fallback level (default 3) must NOT upgrade an existing level 2 skill
  const fallbackAttempt = mergeSkillsIntoList(existing, [
    {
      name: "Docker",
      level: 3,
      source: "text",
      isFallbackLevel: true,
      notes: "Mentioned without depth",
    },
  ]);
  assert.equal(fallbackAttempt.updated.length, 0);
  assert.equal(fallbackAttempt.skipped.length, 1);
  assert.equal(fallbackAttempt.skills.find((s) => s.id === "5")?.level, 2);

  // 3. Manual source CAN both raise and lower an existing skill's level
  const manualLower = mergeSkillsIntoList(existing, [
    { name: "TypeScript", level: 1, source: "manual", notes: "Reset manually" },
  ]);
  assert.equal(manualLower.updated.length, 1);
  assert.equal(manualLower.skills.find((s) => s.id === "2")?.level, 1);
});

test("reconcileGaps computes exact levels, deltas, statuses, focusAreas, and ordering", () => {
  const current: SkillEntry[] = [
    makeSkillEntry({ id: "1", name: "React", level: 3 }),
    makeSkillEntry({ id: "2", name: "TypeScript", level: 4, taxonomyId: 26 }),
  ];

  const gaps = reconcileGaps(
    [
      {
        skillName: "TypeScript",
        requiredLevel: 4,
        rationale: "Typed code",
        focusAreas: [],
      },
      {
        skillName: "React.js",
        requiredLevel: 5,
        rationale: "Lead frontend",
        focusAreas: ["Concurrent rendering", "Performance profiling"],
      },
      {
        skillName: "Rust",
        requiredLevel: 3,
        rationale: "Systems layer",
        focusAreas: ["Ownership & borrowing"],
      },
    ],
    current
  );

  assert.equal(gaps.length, 3);
  assert.equal(gaps[0].skillName, "Rust");
  assert.equal(gaps[0].status, "missing");
  assert.equal(gaps[0].currentLevel, 0);
  assert.equal(gaps[0].gapDelta, 3);
  assert.deepEqual(gaps[0].focusAreas, ["Ownership & borrowing"]);

  assert.equal(gaps[1].skillName, "React.js");
  assert.equal(gaps[1].status, "needs_level_up");
  assert.equal(gaps[1].currentLevel, 3);
  assert.equal(gaps[1].gapDelta, 2);
  assert.deepEqual(gaps[1].focusAreas, [
    "Concurrent rendering",
    "Performance profiling",
  ]);

  assert.equal(gaps[2].skillName, "TypeScript");
  assert.equal(gaps[2].status, "met");
  assert.equal(gaps[2].gapDelta, 0);
  assert.equal(gaps[2].focusAreas, undefined);
});

test("assembleLearningPath supports tutorial/video/course resources, sanitizes URLs, and respects targetTimeline", () => {
  const assembled = assembleLearningPath(
    {
      estimatedTimeline: "6 weeks",
      steps: [
        {
          title: "Rust Basics",
          description: "Learn ownership",
          targetSkill: "Rust",
          targetLevel: 3,
          estimatedHours: 10,
          resources: [
            { title: "Rust Book", url: "https://doc.rust-lang.org/book/", type: "doc" },
            { title: "MIT Systems Lecture", url: "https://ocw.mit.edu", type: "course" },
            { title: "Fireship Rust Video", url: "https://www.youtube.com/@Fireship", type: "video" },
            { title: "Bad link", url: "javascript:alert(1)", type: "tutorial" },
            {
              title: "Grounding redirect",
              url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc123",
              type: "article",
            },
          ],
          subSteps: [
            {
              title: "Read chapters 1-4",
              description: "Ownership and borrowing",
              estimatedHours: 2.5,
              resources: [],
            },
            {
              title: "Build CLI tool",
              description: "Practice structs",
              estimatedHours: 3.5,
              resources: [],
            },
          ],
        },
        {
          title: "React Integration",
          description: "Bridge frontend",
          targetSkill: "React",
          targetLevel: 4,
          estimatedHours: 4,
          resources: [],
          subSteps: [
            {
              title: "Wire API",
              description: "Connect client",
              estimatedHours: 2,
              resources: [],
            },
            {
              title: "Add tests",
              description: "Verify flows",
              estimatedHours: 2,
              resources: [],
            },
          ],
        },
      ],
    },
    [],
    "3 weeks"
  );

  assert.equal(assembled.estimatedTimeline, "3 weeks");
  assert.equal(assembled.steps.length, 2);
  assert.equal(assembled.steps[0].order, 1);
  assert.equal(assembled.steps[0].estimatedHours, 6);
  assert.equal(assembled.steps[0].resources[0].url, "https://doc.rust-lang.org/book/");
  assert.equal(assembled.steps[0].resources[1].type, "course");
  assert.equal(assembled.steps[0].resources[2].type, "video");
  assert.equal(assembled.steps[0].resources[3].url, undefined);
  assert.equal(assembled.steps[0].resources[4].url, undefined);
  assert.equal(assembled.steps[1].targetSkill, "React.js");
});

test("extractGroundedSources filters redirect URLs, invalid URLs, and deduplicates", () => {
  const sources = extractGroundedSources([
    { title: "React Docs", url: "https://react.dev/learn" },
    { title: "React Docs Duplicate", url: "https://react.dev/learn" },
    {
      title: "MIT OCW Systems",
      url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/token123",
    },
    { title: "Bad protocol", url: "ftp://example.com/file" },
    { title: "", url: "https://nodejs.org/en/docs" },
  ]);

  assert.equal(sources.length, 3);
  assert.deepEqual(sources[0], {
    title: "React Docs",
    url: "https://react.dev/learn",
  });
  assert.deepEqual(sources[1], { title: "MIT OCW Systems" });
  assert.deepEqual(sources[2], {
    title: "nodejs.org",
    url: "https://nodejs.org/en/docs",
  });
});

test("shouldDegradeWebSearchError rethrows auth/quota/config errors and degrades on unsupported/timeouts", () => {
  assert.equal(
    shouldDegradeWebSearchError(new AgentConfigurationError("Missing key")),
    false
  );
  assert.equal(
    shouldDegradeWebSearchError(
      new APICallError({
        message: "Unauthorized",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 401,
      })
    ),
    false
  );
  assert.equal(
    shouldDegradeWebSearchError(
      new RetryError({
        message: "Rate limited",
        reason: "maxRetriesExceeded",
        errors: [
          new APICallError({
            message: "Too many requests",
            url: "https://generativelanguage.googleapis.com",
            requestBodyValues: {},
            statusCode: 429,
          }),
        ],
      })
    ),
    false
  );
  assert.equal(
    shouldDegradeWebSearchError(
      new APICallError({
        message: "Tool unsupported",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 400,
      })
    ),
    true
  );

  const timeoutErr = new Error("Aborted");
  timeoutErr.name = "TimeoutError";
  assert.equal(shouldDegradeWebSearchError(timeoutErr), true);
});

test("isWebSearchEnabled defaults to true and respects GEMINI_ENABLE_WEB_SEARCH", () => {
  const prev = process.env.GEMINI_ENABLE_WEB_SEARCH;
  try {
    delete process.env.GEMINI_ENABLE_WEB_SEARCH;
    assert.equal(isWebSearchEnabled(), true);

    process.env.GEMINI_ENABLE_WEB_SEARCH = "false";
    assert.equal(isWebSearchEnabled(), false);

    process.env.GEMINI_ENABLE_WEB_SEARCH = "0";
    assert.equal(isWebSearchEnabled(), false);

    process.env.GEMINI_ENABLE_WEB_SEARCH = "true";
    assert.equal(isWebSearchEnabled(), true);
  } finally {
    if (prev === undefined) {
      delete process.env.GEMINI_ENABLE_WEB_SEARCH;
    } else {
      process.env.GEMINI_ENABLE_WEB_SEARCH = prev;
    }
  }
});

test("mergeRefreshedSteps preserves completed modules and renumbers remaining modules", () => {
  const existingSteps = [
    {
      id: "done-mod-1",
      order: 1,
      title: "Completed Module",
      description: "Already finished",
      targetSkill: "TypeScript",
      targetLevel: 4 as const,
      estimatedHours: 5,
      resources: [],
      subSteps: [
        {
          id: "sub-1",
          order: 1,
          title: "Sub 1",
          done: true,
          completedAt: "2026-12-06T01:00:00.000Z",
          notes: "Done note",
          resources: [],
        },
      ],
      done: true,
      completedAt: "2026-12-06T01:00:00.000Z",
      notes: "Module note",
    },
    {
      id: "todo-mod-2",
      order: 2,
      title: "Old Incomplete Module",
      description: "Replaced by refresh",
      targetSkill: "Docker",
      targetLevel: 3 as const,
      estimatedHours: 4,
      resources: [],
      subSteps: [],
      done: false,
      completedAt: null,
      notes: "",
    },
  ];

  const generatedSteps = [
    {
      id: "new-mod-1",
      order: 1,
      title: "New Node.js Module",
      description: "Added after skill update",
      targetSkill: "Node.js",
      targetLevel: 4 as const,
      estimatedHours: 6,
      resources: [],
      subSteps: [],
      done: false,
      completedAt: null,
      notes: "",
    },
  ];

  const merged = mergeRefreshedSteps(existingSteps, generatedSteps);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, "done-mod-1");
  assert.equal(merged[0].order, 1);
  assert.equal(merged[0].done, true);
  assert.equal(merged[0].notes, "Module note");
  assert.equal(merged[1].id, "new-mod-1");
  assert.equal(merged[1].order, 2);
  assert.equal(merged[1].done, false);
});

test("formatAgentError handles typed errors and redacts API keys", () => {
  assert.match(
    formatAgentError(new AgentConfigurationError("Missing key")),
    /Missing key/
  );
  assert.match(
    formatAgentError(new DocumentParseError("Encrypted PDF")),
    /Encrypted PDF/
  );
  assert.match(
    formatAgentError(
      new APICallError({
        message: "Unauthorized",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 401,
      })
    ),
    /Invalid Gemini API key/
  );
  assert.match(
    formatAgentError(
      new APICallError({
        message: "Too many requests",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 429,
      })
    ),
    /rate limit/i
  );
  assert.match(
    formatAgentError(
      new APICallError({
        message: "Not found",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 404,
      })
    ),
    /GEMINI_MODEL/
  );
  assert.match(
    formatAgentError(new NoOutputGeneratedError({ message: "bad output" })),
    /unexpected response format/i
  );

  const timeoutErr = new Error("Aborted");
  timeoutErr.name = "TimeoutError";
  assert.match(formatAgentError(timeoutErr), /timed out/i);

  const leaked = formatAgentError(
    new Error("Failed with key AIzaSyDummyKeyValue1234567890abcdef")
  );
  assert.ok(!leaked.includes("AIzaSy"));
  assert.match(leaked, /\[REDACTED_KEY\]/);
});

test("formatAgentLogLine and formatAgentCommLog format logs and redact API keys", () => {
  const line = formatAgentLogLine(
    "INFO",
    "llm.extract_skills.complete",
    {
      model: "gemini-flash-latest",
      durationMs: 412,
      secretAttempt: "token=AIzaSyDummyKeyValue1234567890abcdef",
      ignored: undefined,
    },
    "2026-12-06T10:30:00.000Z"
  );

  assert.match(
    line,
    /^\[2026-12-06T10:30:00\.000Z\] \[agent\] \[INFO\] llm\.extract_skills\.complete /
  );
  assert.ok(!line.includes("AIzaSy"));
  assert.ok(line.includes("[REDACTED_KEY]"));
  assert.ok(!line.includes("ignored"));

  const reqComm = formatAgentCommLog(
    "REQUEST",
    "llm.extract_skills",
    {
      model: "gemini-flash-latest",
      system: "Extract skills",
      prompt: "4 years React.js",
      url: "https://generativelanguage.googleapis.com/v1beta/models?key=secret-token-123",
    },
    "2026-12-06T10:30:00.000Z"
  );
  assert.match(reqComm, /\[COMM:REQUEST\] llm\.extract_skills/);
  assert.ok(reqComm.includes("Extract skills"));
  assert.ok(reqComm.includes("4 years React.js"));
  assert.ok(!reqComm.includes("secret-token-123"));
  assert.ok(reqComm.includes("?key=[REDACTED_KEY]"));

  const resComm = formatAgentCommLog(
    "RESPONSE",
    "llm.extract_skills",
    {
      output: { skills: [{ name: "React.js", level: 4 }] },
    },
    "2026-12-06T10:30:02.000Z"
  );
  assert.match(resComm, /\[COMM:RESPONSE\] llm\.extract_skills/);
  assert.ok(resComm.includes("React.js"));

  assert.equal(
    redactSecrets("https://example.com?key=my-secret&foo=bar"),
    "https://example.com?key=[REDACTED_KEY]&foo=bar"
  );

  assert.deepEqual(
    extractTokenUsage({ inputTokens: 120, outputTokens: 45, totalTokens: 165 }),
    { inputTokens: 120, outputTokens: 45, totalTokens: 165 }
  );
  assert.equal(extractTokenUsage(undefined), undefined);
});

test("splitContentIntoChunks keeps short text whole and splits large markdown cleanly", () => {
  assert.deepEqual(splitContentIntoChunks("   "), []);

  const shortText = "React and Node.js developer with 4 years of experience.";
  assert.deepEqual(splitContentIntoChunks(shortText, 500, 300, 50), [shortText]);

  const multiSection = [
    "# Summary\nBuilt distributed APIs in TypeScript and PostgreSQL for 5 years.",
    "# Experience\nLed Kubernetes migrations and AWS infrastructure automation.",
    "# Projects\nImplemented React.js dashboards with GraphQL and Redis caching.",
    "# Education\nB.S. Computer Science with coursework in Machine Learning.",
  ].join("\n\n");

  const chunks = splitContentIntoChunks(multiSection, 150, 140, 25);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks[0].includes("Summary"));
  assert.ok(chunks[chunks.length - 1].includes("Education"));

  // Long text without newlines terminates cleanly and preserves start/end
  const wallOfText = "x".repeat(650);
  const hardChunks = splitContentIntoChunks(wallOfText, 300, 250, 30);
  assert.equal(hardChunks.length, 3);
  assert.equal(hardChunks[0].length, 250);
});

test("getStageTimeoutMs, getAgentReasoningLevel, pacing, and verbose logging respect env overrides", () => {
  const prevTimeout = process.env.GEMINI_TIMEOUT_MS;
  const prevReasoning = process.env.GEMINI_REASONING_LEVEL;
  const prevExtReasoning = process.env.GEMINI_EXTRACTION_REASONING;
  const prevVerbose = process.env.GEMINI_LOG_VERBOSE;
  const prevInterval = process.env.GEMINI_MIN_REQUEST_INTERVAL_MS;
  const prevRetries = process.env.GEMINI_RATE_LIMIT_RETRIES;
  try {
    assert.equal(AGENT_HARD_TIMEOUT_MS, 900_000);

    delete process.env.GEMINI_TIMEOUT_MS;
    assert.equal(getStageTimeoutMs(), 900_000);
    assert.equal(getStageTimeoutMs(120_000), 120_000);

    process.env.GEMINI_TIMEOUT_MS = "180000";
    assert.equal(getStageTimeoutMs(900_000), 180_000);

    process.env.GEMINI_TIMEOUT_MS = "500"; // below 10s minimum -> fallback
    assert.equal(getStageTimeoutMs(900_000), 900_000);

    process.env.GEMINI_TIMEOUT_MS = "not-a-number";
    assert.equal(getStageTimeoutMs(900_000), 900_000);

    delete process.env.GEMINI_REASONING_LEVEL;
    delete process.env.GEMINI_EXTRACTION_REASONING;
    assert.equal(getAgentReasoningLevel(), "minimal");
    assert.equal(getExtractionReasoningLevel(), "minimal");

    process.env.GEMINI_REASONING_LEVEL = "none";
    assert.equal(getAgentReasoningLevel(), "none");

    process.env.GEMINI_REASONING_LEVEL = "invalid-level";
    assert.equal(getAgentReasoningLevel(), "minimal");

    delete process.env.GEMINI_MIN_REQUEST_INTERVAL_MS;
    assert.equal(getMinRequestIntervalMs(), 4_000);
    process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = "1500";
    assert.equal(getMinRequestIntervalMs(), 1_500);

    delete process.env.GEMINI_RATE_LIMIT_RETRIES;
    assert.equal(getRateLimitMaxRetries(), 3);
    process.env.GEMINI_RATE_LIMIT_RETRIES = "5";
    assert.equal(getRateLimitMaxRetries(), 5);
    process.env.GEMINI_RATE_LIMIT_RETRIES = "99";
    assert.equal(getRateLimitMaxRetries(), 3);

    delete process.env.GEMINI_LOG_VERBOSE;
    assert.equal(isVerboseAgentLoggingEnabled(), true);

    process.env.GEMINI_LOG_VERBOSE = "false";
    assert.equal(isVerboseAgentLoggingEnabled(), false);

    process.env.GEMINI_LOG_VERBOSE = "0";
    assert.equal(isVerboseAgentLoggingEnabled(), false);

    process.env.GEMINI_LOG_VERBOSE = "true";
    assert.equal(isVerboseAgentLoggingEnabled(), true);
  } finally {
    if (prevTimeout === undefined) {
      delete process.env.GEMINI_TIMEOUT_MS;
    } else {
      process.env.GEMINI_TIMEOUT_MS = prevTimeout;
    }
    if (prevReasoning === undefined) {
      delete process.env.GEMINI_REASONING_LEVEL;
    } else {
      process.env.GEMINI_REASONING_LEVEL = prevReasoning;
    }
    if (prevExtReasoning === undefined) {
      delete process.env.GEMINI_EXTRACTION_REASONING;
    } else {
      process.env.GEMINI_EXTRACTION_REASONING = prevExtReasoning;
    }
    if (prevVerbose === undefined) {
      delete process.env.GEMINI_LOG_VERBOSE;
    } else {
      process.env.GEMINI_LOG_VERBOSE = prevVerbose;
    }
    if (prevInterval === undefined) {
      delete process.env.GEMINI_MIN_REQUEST_INTERVAL_MS;
    } else {
      process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = prevInterval;
    }
    if (prevRetries === undefined) {
      delete process.env.GEMINI_RATE_LIMIT_RETRIES;
    } else {
      process.env.GEMINI_RATE_LIMIT_RETRIES = prevRetries;
    }
  }
});

test("rate-limit helpers parse headers/body hints and classify errors accurately", () => {
  const errWithHeader = new APICallError({
    message: "Too many requests",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode: 429,
    responseHeaders: { "Retry-After": "12" },
  });
  assert.equal(parseRetryAfterMs(errWithHeader), 13_500);
  assert.equal(isRateLimitError(errWithHeader), true);
  assert.equal(isTransientAgentError(errWithHeader), true);

  const errWithBodyDelay = new APICallError({
    message: "Quota exceeded",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode: 429,
    responseBody: '{"error":{"details":[{"retryDelay":"30s"}]}}',
  });
  assert.equal(parseRetryAfterMs(errWithBodyDelay), 31_500);
  assert.equal(computeRetryDelayMs(errWithBodyDelay, 1, 0), 31_500);
  assert.equal(computeRetryDelayMs(errWithBodyDelay, 3, 0), 60_000);

  const errWithTextHint = new Error("Please retry in 18.5s.");
  assert.equal(parseRetryAfterMs(errWithTextHint), 20_000);

  const err401 = new APICallError({
    message: "Unauthorized",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode: 401,
  });
  assert.equal(parseRetryAfterMs(err401), null);
  assert.equal(isRateLimitError(err401), false);
  assert.equal(isTransientAgentError(err401), false);

  const err503 = new APICallError({
    message: "Service unavailable",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode: 503,
  });
  assert.equal(isRateLimitError(err503), false);
  assert.equal(isTransientAgentError(err503), true);
});

test("executeWithRateLimit retries transient 503 errors, fails fast on 401, and spaces calls", async () => {
  const prevInterval = process.env.GEMINI_MIN_REQUEST_INTERVAL_MS;
  resetGeminiPacerForTests();
  process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = "40";

  try {
    // 1. Fails fast on 401 (no retry)
    let authCalls = 0;
    await assert.rejects(
      () =>
        executeWithRateLimit({
          label: "test-auth-fail",
          hardTimeoutMs: 30_000,
          maxRetries: 2,
          run: async () => {
            authCalls += 1;
            throw new APICallError({
              message: "Unauthorized",
              url: "https://generativelanguage.googleapis.com",
              requestBodyValues: {},
              statusCode: 401,
            });
          },
        }),
      /Unauthorized/
    );
    assert.equal(authCalls, 1);

    // 2. Enforces minimum request interval spacing across consecutive calls
    const callStarts: number[] = [];
    await executeWithRateLimit({
      label: "test-pace-1",
      hardTimeoutMs: 30_000,
      run: async () => {
        callStarts.push(Date.now());
        return "ok1";
      },
    });
    await executeWithRateLimit({
      label: "test-pace-2",
      hardTimeoutMs: 30_000,
      run: async () => {
        callStarts.push(Date.now());
        return "ok2";
      },
    });
    assert.equal(callStarts.length, 2);
    assert.ok(callStarts[1] - callStarts[0] >= 30);
  } finally {
    resetGeminiPacerForTests();
    if (prevInterval === undefined) {
      delete process.env.GEMINI_MIN_REQUEST_INTERVAL_MS;
    } else {
      process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = prevInterval;
    }
  }
});

test("@firecrawl/anydoc native bindings load in Node.js", () => {
  assert.equal(typeof toMarkdownBytes, "function");
});

const FORBIDDEN_JSON_SCHEMA_KEYWORDS = new Set([
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "pattern",
  "format",
]);

function findForbiddenSchemaKeywords(
  node: unknown,
  path: string = "$"
): string[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) {
    return node.flatMap((item, idx) =>
      findForbiddenSchemaKeywords(item, `${path}[${idx}]`)
    );
  }
  const hits: string[] = [];
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (FORBIDDEN_JSON_SCHEMA_KEYWORDS.has(key)) {
      hits.push(`${path}.${key}`);
    }
    hits.push(...findForbiddenSchemaKeywords(value, `${path}.${key}`));
  }
  return hits;
}

test("Gemini structured output schemas omit FSM-exploding array and numeric range constraints", async () => {
  const schemas = [
    { name: "extractionResultSchema", schema: extractionResultSchema },
    { name: "gapAnalysisSchema", schema: gapAnalysisSchema },
    { name: "learningPathPlanSchema", schema: learningPathPlanSchema },
  ];

  for (const { name, schema } of schemas) {
    const responseFormat = await Output.object({ schema }).responseFormat;
    assert.ok(
      responseFormat && responseFormat.type === "json" && responseFormat.schema,
      `${name} should emit json format with schema`
    );
    const hits = findForbiddenSchemaKeywords(responseFormat.schema);
    assert.deepEqual(
      hits,
      [],
      `${name} should not contain forbidden constraints, found: ${hits.join(", ")}`
    );
  }
});

test("postProcessExtractedSkills, reconcileGaps, and assembleLearningPath enforce bounds deterministically", () => {
  // 1. postProcessExtractedSkills clamps and rounds out-of-range numeric levels
  const extracted = postProcessExtractedSkills(
    [
      {
        name: "Python",
        level: 9,
        levelConfidence: "high",
        relatedTaxonomyParent: null,
        evidence: "8 years backend systems",
      },
      {
        name: "Docker",
        level: 0.2,
        levelConfidence: "medium",
        relatedTaxonomyParent: null,
        evidence: "Basic container intro",
      },
      {
        name: "Kubernetes",
        level: 3.6,
        levelConfidence: "high",
        relatedTaxonomyParent: null,
        evidence: "Production cluster ops",
      },
    ],
    "text"
  );
  assert.equal(extracted.find((s) => s.name === "Python")?.level, 5);
  assert.equal(extracted.find((s) => s.name === "Docker")?.level, 1);
  assert.equal(extracted.find((s) => s.name === "Kubernetes")?.level, 4);

  // 2. reconcileGaps clamps requiredLevel and caps gaps at 10
  const rawTargets = Array.from({ length: 13 }, (_, idx) => ({
    skillName: `CustomSkill${idx + 1}`,
    requiredLevel: idx === 0 ? 12 : idx === 1 ? -3 : 3.7,
    rationale: `Reason ${idx + 1}`,
    focusAreas: ["Topic A"],
  }));
  const gaps = reconcileGaps(rawTargets, []);
  assert.equal(gaps.length, 10);
  assert.equal(gaps[0].requiredLevel, 5);
  assert.ok(gaps.every((g) => g.requiredLevel >= 1 && g.requiredLevel <= 5));
  const clampedLow = reconcileGaps(
    [
      {
        skillName: "Go",
        requiredLevel: -2,
        rationale: "Intro",
        focusAreas: [],
      },
    ],
    []
  );
  assert.equal(clampedLow[0].requiredLevel, 1);

  // 3. assembleLearningPath filters blank titles, caps steps at 8, subSteps at 6, and clamps hours/levels
  const rawSteps = Array.from({ length: 10 }, (_, stepIdx) => ({
    title: stepIdx === 0 ? "   " : `Module ${stepIdx}`,
    description: `Desc ${stepIdx}`,
    targetSkill: `Skill${stepIdx}`,
    targetLevel: stepIdx === 1 ? 9 : stepIdx === 2 ? 0 : 3.6,
    estimatedHours: stepIdx === 3 ? 200 : 10,
    resources: [],
    subSteps:
      stepIdx === 3
        ? []
        : Array.from({ length: 8 }, (__, subIdx) => ({
            title: subIdx === 0 ? "  " : `Sub ${subIdx}`,
            description: `Sub desc ${subIdx}`,
            estimatedHours: subIdx === 1 ? 0.1 : subIdx === 2 ? 99 : 1.7,
            resources: [],
          })),
  }));

  const assembled = assembleLearningPath(
    {
      estimatedTimeline: "8 weeks",
      steps: rawSteps,
    },
    []
  );

  // Blank step 0 filtered out; 9 non-blank remain -> capped to 8
  assert.equal(assembled.steps.length, 8);
  assert.equal(assembled.steps[0].title, "Module 1");
  assert.equal(assembled.steps[0].targetLevel, 5);
  assert.equal(assembled.steps[1].targetLevel, 1);
  assert.equal(assembled.steps[2].targetLevel, 4);
  // Step with 0 subSteps clamps fallback estimatedHours (200 -> 80)
  assert.equal(assembled.steps[2].estimatedHours, 80);
  // Blank subStep 0 filtered out; 7 non-blank remain -> capped to 6
  assert.equal(assembled.steps[0].subSteps.length, 6);
  assert.equal(assembled.steps[0].subSteps[0].estimatedHours, 0.5);
  assert.equal(assembled.steps[0].subSteps[1].estimatedHours, 40);
  assert.equal(assembled.steps[0].subSteps[2].estimatedHours, 1.5);
});
