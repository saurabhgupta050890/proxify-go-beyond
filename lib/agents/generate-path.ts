import crypto from "node:crypto";

import { APICallError, Output, RetryError, generateText } from "ai";
import { z } from "zod";

import {
  AGENT_TIMEOUTS,
  getAgentReasoningLevel,
  getGeminiModelId,
  getGeminiProvider,
  getStageTimeoutMs,
  isWebSearchEnabled,
} from "@/lib/agents/config";
import { AgentConfigurationError } from "@/lib/agents/errors";
import {
  extractTokenUsage,
  logAgentComm,
  logAgentError,
  logAgentInfo,
  logAgentWarn,
} from "@/lib/agents/logger";
import {
  type RateLimitWaitInfo,
  executeWithRateLimit,
} from "@/lib/agents/rate-limit";
import {
  type AgentProgressCallback,
  type ExistingPathProgress,
  type GenerateLearningPathInput,
  type GeneratedLearningPathOutput,
} from "@/lib/agents/types";
import {
  formatTaxonomyForPrompt,
  resolveCanonicalSkillName,
} from "@/lib/taxonomy";
import {
  type LearningResource,
  type LearningStep,
  type LearningSubStep,
  type SkillEntry,
  type SkillGapItem,
  type SkillGapStatus,
  type SkillLevel,
  normalizeSkillLevel,
} from "@/lib/types";

const gapCandidateSchema = z.object({
  skillName: z
    .string()
    .describe(
      "Target skill name. Use exact skills.json name when equivalent, or a concise real-world skill name if outside the taxonomy."
    ),
  requiredLevel: z
    .number()
    .describe(
      "Target proficiency level (integer 1-5) required to achieve the goal."
    ),
  rationale: z
    .string()
    .describe(
      "Concise explanation of why this skill and level matter for the goal given the learner's existing profile."
    ),
  focusAreas: z
    .array(z.string())
    .describe(
      "Up to 5 specific sub-topics or modules needed to reach requiredLevel, especially concrete advanced/specialized topics for skills the learner already has."
    ),
});

export const gapAnalysisSchema = z.object({
  targetSkills: z.array(gapCandidateSchema),
});

const resourceSchema = z.object({
  title: z.string(),
  url: z
    .string()
    .nullable()
    .describe("Verified URL, or null for hands-on exercises."),
  type: z.enum([
    "doc",
    "tutorial",
    "video",
    "course",
    "article",
    "repo",
    "exercise",
  ]),
});

const subStepSchema = z.object({
  title: z.string(),
  description: z.string(),
  estimatedHours: z.number(),
  resources: z.array(resourceSchema),
});

const stepSchema = z.object({
  title: z.string(),
  description: z.string(),
  targetSkill: z.string(),
  targetLevel: z.number(),
  estimatedHours: z.number(),
  resources: z.array(resourceSchema),
  subSteps: z.array(subStepSchema),
});

export const learningPathPlanSchema = z.object({
  estimatedTimeline: z.string(),
  steps: z.array(stepSchema),
});

export type RawGapCandidate = z.infer<typeof gapCandidateSchema>;
export type RawLearningPathPlan = z.infer<typeof learningPathPlanSchema>;

const GAP_STATUS_ORDER: Record<SkillGapStatus, number> = {
  missing: 0,
  needs_level_up: 1,
  met: 2,
};

const GROUNDING_REDIRECT_HOST = "vertexaisearch.cloud.google.com";

function isGroundingRedirectUrl(parsed: URL): boolean {
  return parsed.hostname.toLowerCase() === GROUNDING_REDIRECT_HOST;
}

function sanitizeHttpUrl(rawUrl: string | null | undefined): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !isGroundingRedirectUrl(parsed)
    ) {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export interface GroundedSource {
  title: string;
  url?: string;
}

/**
 * Normalizes URL sources returned by Gemini Google Search grounding, stripping
 * temporary vertexaisearch redirect links while preserving clean titles and
 * canonical direct URLs.
 */
export function extractGroundedSources(sources: unknown): GroundedSource[] {
  if (!Array.isArray(sources)) return [];

  const deduped: GroundedSource[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

  for (const item of sources) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as { url?: unknown; title?: unknown };
    if (typeof candidate.url !== "string") continue;

    const rawTitle =
      typeof candidate.title === "string" ? candidate.title.trim() : "";

    let parsed: URL;
    try {
      parsed = new URL(candidate.url.trim());
    } catch {
      continue;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      continue;
    }

    if (isGroundingRedirectUrl(parsed)) {
      if (!rawTitle) continue;
      const titleKey = rawTitle.toLowerCase();
      if (seenTitles.has(titleKey)) continue;
      seenTitles.add(titleKey);
      deduped.push({ title: rawTitle });
    } else {
      const cleanUrl = parsed.toString();
      if (seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);
      const displayTitle = rawTitle || parsed.hostname;
      seenTitles.add(displayTitle.toLowerCase());
      deduped.push({ title: displayTitle, url: cleanUrl });
    }

    if (deduped.length >= 20) break;
  }

  return deduped;
}

/**
 * Determines whether an error during optional Stage 2 live web search should
 * degrade gracefully to Stage 3 rather than failing the entire learning path.
 * Missing API keys, 401/403 auth errors, and 429 quota limits are re-thrown.
 */
export function shouldDegradeWebSearchError(error: unknown): boolean {
  if (error instanceof AgentConfigurationError) {
    return false;
  }

  const rootError = RetryError.isInstance(error)
    ? (error.lastError ?? error)
    : error;

  if (APICallError.isInstance(rootError)) {
    const status = rootError.statusCode;
    if (status === 401 || status === 403 || status === 429) {
      return false;
    }
  }

  return true;
}

function sanitizeResources(
  rawResources: Array<z.infer<typeof resourceSchema>>
): LearningResource[] {
  const result: LearningResource[] = [];
  for (const item of rawResources) {
    const title = item.title.trim();
    if (!title) continue;
    const url = sanitizeHttpUrl(item.url);
    result.push({
      title,
      type: item.type,
      ...(url ? { url } : {}),
    });
  }
  return result;
}

function coerceSkillLevel(val: unknown): SkillLevel {
  if (typeof val === "number" && Number.isFinite(val)) {
    const clamped = Math.min(5, Math.max(1, Math.round(val)));
    return normalizeSkillLevel(clamped);
  }
  return normalizeSkillLevel(val);
}

function roundHalfHour(hours: number): number {
  if (!Number.isFinite(hours)) return 1;
  const rounded = Math.round(hours * 2) / 2;
  return Math.min(40, Math.max(0.5, rounded));
}

function cleanFocusAreas(areas?: string[]): string[] | undefined {
  if (!areas || areas.length === 0) return undefined;
  const cleaned = areas.map((a) => a.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned.slice(0, 5) : undefined;
}

/**
 * Deterministically reconciles LLM-selected target skills against the user's
 * actual rubric so currentLevel, gapDelta, status, and taxonomyId are always exact.
 */
export function reconcileGaps(
  rawTargets: RawGapCandidate[],
  currentSkills: SkillEntry[]
): SkillGapItem[] {
  const currentByCanonical = new Map<string, SkillEntry>();
  for (const entry of currentSkills) {
    const { canonicalName } = resolveCanonicalSkillName(entry.name);
    if (canonicalName) {
      currentByCanonical.set(canonicalName.toLowerCase(), entry);
    }
  }

  const dedupedTargets = new Map<
    string,
    {
      skillName: string;
      taxonomyId: number | null;
      requiredLevel: SkillLevel;
      rationale: string;
      focusAreas?: string[];
    }
  >();

  for (const target of rawTargets) {
    const { canonicalName, taxonomyMatch } = resolveCanonicalSkillName(
      target.skillName
    );
    if (!canonicalName) continue;

    const requiredLevel = coerceSkillLevel(target.requiredLevel);
    const key = canonicalName.toLowerCase();
    const existingTarget = dedupedTargets.get(key);
    const focusAreas = cleanFocusAreas(target.focusAreas);

    if (!existingTarget || requiredLevel > existingTarget.requiredLevel) {
      dedupedTargets.set(key, {
        skillName: canonicalName,
        taxonomyId: taxonomyMatch?.id ?? null,
        requiredLevel,
        rationale: target.rationale.trim(),
        ...(focusAreas ? { focusAreas } : {}),
      });
    }
  }

  const reconciled: SkillGapItem[] = [];
  for (const target of dedupedTargets.values()) {
    const existing = currentByCanonical.get(target.skillName.toLowerCase());
    const currentLevel = existing?.level ?? 0;
    const gapDelta = Math.max(0, target.requiredLevel - currentLevel);
    const status: SkillGapStatus =
      currentLevel === 0
        ? "missing"
        : currentLevel < target.requiredLevel
          ? "needs_level_up"
          : "met";

    reconciled.push({
      skillName: target.skillName,
      taxonomyId: target.taxonomyId,
      currentLevel,
      requiredLevel: target.requiredLevel,
      gapDelta,
      status,
      rationale: target.rationale,
      ...(target.focusAreas ? { focusAreas: target.focusAreas } : {}),
    });
  }

  return reconciled
    .sort((a, b) => {
      const statusDiff = GAP_STATUS_ORDER[a.status] - GAP_STATUS_ORDER[b.status];
      if (statusDiff !== 0) return statusDiff;
      return b.gapDelta - a.gapDelta;
    })
    .slice(0, 10);
}

/**
 * Deterministically assigns UUIDs, ordering, sanitized URLs, and consistent
 * time estimates to the Stage 2 curriculum output.
 */
export function assembleLearningPath(
  plan: RawLearningPathPlan,
  gaps: SkillGapItem[],
  targetTimeline?: string
): GeneratedLearningPathOutput {
  const validSteps = plan.steps
    .filter((step) => step.title.trim().length > 0)
    .slice(0, 8);

  const steps: LearningStep[] = validSteps.map((step, stepIdx) => {
    const { canonicalName } = resolveCanonicalSkillName(step.targetSkill);
    const validSubSteps = step.subSteps
      .filter((sub) => sub.title.trim().length > 0)
      .slice(0, 6);
    const subSteps: LearningSubStep[] = validSubSteps.map((sub, subIdx) => ({
      id: crypto.randomUUID(),
      order: subIdx + 1,
      title: sub.title.trim(),
      description: sub.description.trim(),
      estimatedHours: roundHalfHour(sub.estimatedHours),
      done: false,
      completedAt: null,
      notes: "",
      resources: sanitizeResources(sub.resources),
    }));

    const subStepHours = subSteps.reduce(
      (sum, sub) => sum + (sub.estimatedHours ?? 0),
      0
    );
    const fallbackStepHours = Number.isFinite(step.estimatedHours)
      ? Math.min(80, Math.max(1, Math.round(step.estimatedHours)))
      : 4;
    const estimatedHours =
      subSteps.length > 0
        ? Math.max(1, Math.round(subStepHours))
        : fallbackStepHours;

    return {
      id: crypto.randomUUID(),
      order: stepIdx + 1,
      title: step.title.trim(),
      description: step.description.trim(),
      targetSkill: canonicalName || step.targetSkill.trim(),
      targetLevel: coerceSkillLevel(step.targetLevel),
      estimatedHours,
      resources: sanitizeResources(step.resources),
      subSteps,
      done: false,
      completedAt: null,
      notes: "",
    };
  });

  const totalHours = steps.reduce((sum, step) => sum + step.estimatedHours, 0);
  const estimatedWeeks = Math.max(1, Math.ceil(totalHours / 8));
  const fallbackTimeline = `${estimatedWeeks} week${estimatedWeeks === 1 ? "" : "s"} (~${totalHours} hrs)`;

  const estimatedTimeline =
    targetTimeline && targetTimeline.trim().length > 0
      ? targetTimeline.trim()
      : plan.estimatedTimeline.trim() || fallbackTimeline;

  return {
    estimatedTimeline,
    gaps,
    steps,
  };
}

/**
 * Preserves already-completed modules verbatim when refreshing an in-progress
 * learning path and appends newly generated modules sequentially.
 */
export function mergeRefreshedSteps(
  existingSteps: LearningStep[],
  generatedSteps: LearningStep[]
): LearningStep[] {
  const completedExisting = [...existingSteps]
    .filter((step) => step.done)
    .sort((a, b) => a.order - b.order)
    .map((step, idx) => ({
      ...step,
      order: idx + 1,
      subSteps: [...(step.subSteps ?? [])]
        .sort((a, b) => a.order - b.order)
        .map((sub, subIdx) => ({ ...sub, order: subIdx + 1 })),
    }));

  const offset = completedExisting.length;
  const remaining = generatedSteps.map((step, idx) => ({
    ...step,
    order: offset + idx + 1,
    subSteps: [...(step.subSteps ?? [])].map((sub, subIdx) => ({
      ...sub,
      order: subIdx + 1,
    })),
  }));

  return [...completedExisting, ...remaining];
}

function formatCurrentSkillsSummary(skills: SkillEntry[]): string {
  if (skills.length === 0) return "(none)";
  return skills
    .map(
      (s) =>
        `- ${s.name}: level ${s.level}/5${s.parentName ? ` [domain: ${s.parentName}]` : ""}${s.notes ? ` (${s.notes})` : ""}`
    )
    .join("\n");
}

function formatExistingProgress(progress?: ExistingPathProgress): string {
  if (!progress) return "";
  const lines: string[] = [];
  if (progress.completedModules.length > 0) {
    lines.push("Already Completed Modules (DO NOT regenerate these):");
    for (const mod of progress.completedModules) {
      lines.push(
        `- ${mod.title} (${mod.targetSkill} · Target ${mod.targetLevel}/5)`
      );
    }
  }
  if (progress.completedSubStepTitles.length > 0) {
    lines.push("Already Completed Sub-Steps:");
    for (const title of progress.completedSubStepTitles) {
      lines.push(`- ${title}`);
    }
  }
  return lines.join("\n");
}

function formatPathWaitMessage(
  waitInfo: RateLimitWaitInfo,
  stageLabel: string
): string {
  const secs = Math.max(1, Math.ceil(waitInfo.waitMs / 1_000));
  if (waitInfo.kind === "rate_limit") {
    return `Rate limit reached during ${stageLabel} — waiting ${secs}s before retry ${waitInfo.attempt}/${waitInfo.maxRetries}...`;
  }
  if (waitInfo.kind === "transient") {
    return `Temporary API issue during ${stageLabel} — waiting ${secs}s before retry ${waitInfo.attempt}/${waitInfo.maxRetries}...`;
  }
  return `Pacing ${stageLabel} request (${secs}s)...`;
}

/**
 * Three-stage Gemini agent:
 * 1) Profile-aware gap analysis (structured JSON, checkpointed)
 * 2) Live Google Search grounding for real docs, tutorials, videos & courses (checkpointed)
 * 3) Modular curriculum design with granular sub-steps & curated resources
 */
export async function generateLearningPathAgent(
  input: GenerateLearningPathInput,
  onProgress: AgentProgressCallback
): Promise<GeneratedLearningPathOutput> {
  const provider = getGeminiProvider();
  const modelId = getGeminiModelId();
  const model = provider(modelId);
  const reasoning = getAgentReasoningLevel();
  const taxonomyList = formatTaxonomyForPrompt();
  const existingProgressText = formatExistingProgress(input.existingProgress);
  const isRefresh = Boolean(input.existingProgress);
  const savedCheckpoint =
    input.checkpoint?.kind === "learning_path" ? input.checkpoint : undefined;

  let gaps: SkillGapItem[];

  if (savedCheckpoint?.gaps && savedCheckpoint.gaps.length > 0) {
    gaps = savedCheckpoint.gaps;
    logAgentInfo("llm.gap_analysis.cached", {
      gapsCount: gaps.length,
    });
    await onProgress(
      "Reusing saved gap analysis from previous attempt...",
      40
    );
  } else {
    await onProgress("Analyzing skill gaps against profile & taxonomy...", 15);

    const stage1TimeoutMs = getStageTimeoutMs(AGENT_TIMEOUTS.gapAnalysisMs);
    const stage1StartedAt = Date.now();
    const stage1System = [
      "You are an expert engineering mentor performing profile-aware skill gap analysis.",
      "Given a learner's goal, their full existing skill rubric (1-5 scale), and the skills.json taxonomy graph:",
      "1. Context & Profile Alignment: Always ground target skills in the learner's existing profile and base stack—especially for 'role' and 'project' goals—unless the goal explicitly requests a different stack.",
      "   - Example: If the learner has JavaScript / React.js as their base skill and targets a Full Stack role, select Node.js, Express.js or Next.js, TypeScript, and PostgreSQL / REST API rather than switching them to an unrelated ecosystem like Java or PHP.",
      "   - Example: If Python is their base skill, align backend/data targets to Python (FastAPI, Django, Pandas, etc.).",
      "2. Cover BOTH Existing-Skill Gaps and New Skills: Identify 4-8 prioritized target skills combining:",
      "   - Existing skills in their rubric that need a higher proficiency level for the goal (needs_level_up).",
      "   - Essential missing skills not yet in their rubric (missing).",
      "   - 1-2 key already-met strengths directly supporting the goal.",
      "3. Granular Focus Areas for Existing Skills: Whenever a target skill is already present in the learner's rubric at a lower level, populate focusAreas with 3-5 specific missing modules/topics needed to bridge from their currentLevel to requiredLevel (e.g., for JavaScript 3->5: event loop internals, memory profiling, TypeScript generics, async concurrency patterns, testing architecture—NEVER generic basics).",
      "4. Use exact skills.json canonical names when equivalent; add out-of-taxonomy skills where essential (e.g., Rust, WebAssembly, Kafka, System Design).",
      "5. If existing progress from a path refresh is provided, re-evaluate gaps against the learner's latest rubric so newly added or leveled-up skills are accurately reflected.",
      "",
      `Canonical Skill Taxonomy Graph (skills.json):\n${taxonomyList}`,
    ].join("\n");
    const stage1Prompt = [
      `Goal Type: ${input.goalType}`,
      `Goal Title: ${input.goalTitle}`,
      input.goalDescription
        ? `Goal Context: ${input.goalDescription}`
        : "Goal Context: (not provided)",
      input.targetTimeline
        ? `Target Timeline: ${input.targetTimeline}`
        : "Target Timeline: (auto-estimate)",
      "",
      "Current Learner Skill Rubric:",
      formatCurrentSkillsSummary(input.currentSkills),
      ...(existingProgressText ? ["", existingProgressText] : []),
    ].join("\n");

    logAgentInfo("llm.gap_analysis.start", {
      model: modelId,
      goalType: input.goalType,
      currentSkillsCount: input.currentSkills.length,
      isRefresh,
      reasoning,
      timeoutMs: stage1TimeoutMs,
    });
    logAgentComm("REQUEST", "llm.gap_analysis", {
      model: modelId,
      reasoning,
      temperature: 0.2,
      timeoutMs: stage1TimeoutMs,
      system: stage1System,
      prompt: stage1Prompt,
    });

    let stage1;
    try {
      stage1 = await executeWithRateLimit({
        label: "gap_analysis",
        hardTimeoutMs: stage1TimeoutMs,
        onWait: async (waitInfo) => {
          await onProgress(
            formatPathWaitMessage(waitInfo, "gap analysis"),
            15
          );
        },
        run: (remainingMs) =>
          generateText({
            model,
            reasoning,
            temperature: 0.2,
            maxRetries: 0,
            timeout: {
              totalMs: remainingMs,
            },
            providerOptions: {
              google: {
                structuredOutputs: true,
              },
            },
            output: Output.object({
              schema: gapAnalysisSchema,
            }),
            system: stage1System,
            prompt: stage1Prompt,
          }),
      });
    } catch (error) {
      logAgentError("llm.gap_analysis.error", error, {
        model: modelId,
        goalType: input.goalType,
        durationMs: Date.now() - stage1StartedAt,
      });
      throw error;
    }

    const stage1Usage = extractTokenUsage(stage1.usage);
    logAgentComm("RESPONSE", "llm.gap_analysis", {
      model: modelId,
      durationMs: Date.now() - stage1StartedAt,
      finishReason: stage1.finishReason,
      warnings: stage1.warnings,
      usage: stage1Usage,
      output: stage1.output,
    });

    gaps = reconcileGaps(stage1.output.targetSkills, input.currentSkills);
    if (gaps.length === 0) {
      throw new Error(
        "Gap analysis returned no target skills. Click Retry in Agent Activity to try again."
      );
    }
    const missingCount = gaps.filter((g) => g.status === "missing").length;
    const levelUpCount = gaps.filter((g) => g.status === "needs_level_up").length;
    const metCount = gaps.filter((g) => g.status === "met").length;

    logAgentInfo("llm.gap_analysis.complete", {
      model: modelId,
      durationMs: Date.now() - stage1StartedAt,
      gapsCount: gaps.length,
      missingCount,
      levelUpCount,
      metCount,
      usage: stage1Usage,
    });

    await input.onCheckpoint?.({
      kind: "learning_path",
      gaps,
    });
  }

  const actionableGaps = gaps.filter(
    (g) => g.status === "missing" || g.status === "needs_level_up"
  );

  let webResearchSummary = "";
  let groundedSources: GroundedSource[] = [];

  if (savedCheckpoint?.webResearchDone) {
    webResearchSummary = savedCheckpoint.webResearchSummary ?? "";
    groundedSources = savedCheckpoint.groundedSources ?? [];
    logAgentInfo("llm.web_search.cached", {
      sourcesCount: groundedSources.length,
      summaryChars: webResearchSummary.length,
    });
    await onProgress(
      "Reusing saved web research from previous attempt...",
      68
    );
  } else if (isWebSearchEnabled() && actionableGaps.length > 0) {
    await onProgress(
      "Searching the web for docs, courses & videos...",
      45
    );

    const stage2TimeoutMs = getStageTimeoutMs(AGENT_TIMEOUTS.webResearchMs);
    const stage2StartedAt = Date.now();
    const stage2System = [
      "You are a technical learning researcher with live Google Search.",
      "Search for current, high-quality, reputable learning resources for each target skill gap and its focus areas:",
      "- Official documentation (doc)",
      "- Practical step-by-step tutorials (tutorial)",
      "- Structured courses from MIT OpenCourseWare, Coursera, edX, Full Stack Open, or official vendor academies (course)",
      "- Reputable educational YouTube channels/playlists such as MIT OpenCourseWare, CS50, Fireship, Traversy Media, Web Dev Simplified, Corey Schafer, Hussein Nasser, TechWorld with Nana, ByteByteGo, 3Blue1Brown (video)",
      "Return a concise brief (under 1,200 words) grouped by skill and focus area, including resource titles, types, and exact canonical URLs you observed in search results.",
    ].join("\n");
    const stage2Prompt = [
      `Goal (${input.goalType}): ${input.goalTitle}`,
      input.goalDescription ? `Context: ${input.goalDescription}` : "",
      "",
      "Actionable Skill Gaps to Research:",
      JSON.stringify(
        actionableGaps.map((g) => ({
          skillName: g.skillName,
          status: g.status,
          currentLevel: g.currentLevel,
          requiredLevel: g.requiredLevel,
          focusAreas: g.focusAreas ?? [],
        })),
        null,
        2
      ),
    ]
      .filter(Boolean)
      .join("\n");

    logAgentInfo("llm.web_search.start", {
      model: modelId,
      actionableGapsCount: actionableGaps.length,
      reasoning,
      timeoutMs: stage2TimeoutMs,
    });
    logAgentComm("REQUEST", "llm.web_search", {
      model: modelId,
      reasoning,
      temperature: 0.2,
      tools: ["google_search"],
      timeoutMs: stage2TimeoutMs,
      system: stage2System,
      prompt: stage2Prompt,
    });

    try {
      const research = await executeWithRateLimit({
        label: "web_search",
        hardTimeoutMs: stage2TimeoutMs,
        maxRetries: 1,
        onWait: async (waitInfo) => {
          await onProgress(
            formatPathWaitMessage(waitInfo, "web resource search"),
            45
          );
        },
        run: (remainingMs) =>
          generateText({
            model,
            reasoning,
            temperature: 0.2,
            maxRetries: 0,
            timeout: {
              totalMs: remainingMs,
            },
            tools: {
              google_search: provider.tools.googleSearch({}),
            },
            system: stage2System,
            prompt: stage2Prompt,
          }),
      });

      webResearchSummary = research.text.trim();
      groundedSources = extractGroundedSources(research.sources);
      const stage2Usage = extractTokenUsage(research.usage);
      logAgentComm("RESPONSE", "llm.web_search", {
        model: modelId,
        durationMs: Date.now() - stage2StartedAt,
        finishReason: research.finishReason,
        warnings: research.warnings,
        usage: stage2Usage,
        text: webResearchSummary,
        sources: groundedSources,
      });
      logAgentInfo("llm.web_search.complete", {
        model: modelId,
        durationMs: Date.now() - stage2StartedAt,
        sourcesCount: groundedSources.length,
        summaryChars: webResearchSummary.length,
        usage: stage2Usage,
      });
    } catch (error) {
      if (!shouldDegradeWebSearchError(error)) {
        logAgentError("llm.web_search.error", error, {
          model: modelId,
          durationMs: Date.now() - stage2StartedAt,
        });
        throw error;
      }
      logAgentWarn("llm.web_search.degraded", {
        model: modelId,
        durationMs: Date.now() - stage2StartedAt,
        reason: error instanceof Error ? error.message : String(error),
      });
      webResearchSummary = "";
      groundedSources = [];
    }

    await input.onCheckpoint?.({
      kind: "learning_path",
      gaps,
      webResearchDone: true,
      webResearchSummary,
      groundedSources,
    });
  }

  await onProgress("Designing modular steps & curated resources...", 70);

  const sourcesListText =
    groundedSources.length > 0
      ? groundedSources
          .map((s) => (s.url ? `- ${s.title}: ${s.url}` : `- ${s.title}`))
          .join("\n")
      : "";

  const stage3TimeoutMs = getStageTimeoutMs(AGENT_TIMEOUTS.pathPlanMs);
  const stage3StartedAt = Date.now();
  const stage3System = [
    "You are an expert technical curriculum architect.",
    "Design a modular, granular learning path tailored to the learner's existing profile and verified gaps.",
    "GUIDELINES:",
    "1. Modularity & Granularity: Divide the path into 1-8 cohesive modules (typically 3-7 modules; or 1-5 remaining modules during a path refresh). Each module must contain 2-6 (typically 3-5) granular, concrete sub-steps ('things to learn and build') with realistic positive estimatedHours and an integer targetLevel (1-5).",
    "2. Extra Granularity for Filling Gaps in Existing Skills (needs_level_up):",
    "   - When a module targets a skill where currentLevel > 0, DO NOT repeat introductory basics the learner already knows.",
    "   - Generate highly granular, targeted sub-steps (4-5 sub-steps) focused specifically on the gap's focusAreas and bridging from currentLevel to requiredLevel (e.g., specific advanced modules, internals, performance, error-handling, or architectural patterns for an already-known language or framework).",
    "3. Bridge from Known Skills: Reference the learner's existing/met skills so new technologies are taught by contrast and integration with what they already know.",
    "4. High-Quality External Resources (docs, tutorials, videos, courses, repos, exercises):",
    "   - Attach 1-3 concrete external resources to modules and granular sub-steps using types: 'doc', 'tutorial', 'video', 'course', 'article', 'repo', 'exercise'.",
    "   - When Live Web Search Findings are provided below, prioritize those verified URLs and high-quality channels/courses.",
    "   - Actively include reputable educational sources: official docs (MDN, react.dev, nodejs.org, postgresql.org, kubernetes.io), structured courses (MIT OpenCourseWare, Coursera, edX, Full Stack Open), and high-quality YouTube channels (MIT OpenCourseWare, CS50, Fireship, Traversy Media, Web Dev Simplified, Corey Schafer, Hussein Nasser, TechWorld with Nana, ByteByteGo, 3Blue1Brown).",
    "   - URL RELIABILITY RULE: NEVER output vertexaisearch.cloud.google.com redirect URLs, and NEVER fabricate unverified deep paths or /watch?v=... IDs. Use verified direct URLs from Live Web Search Findings, verified top-level official/channel URLs, or clean search URLs on YouTube/Coursera. Set url to null for hands-on exercises.",
    "5. Refresh Continuity: If Already Completed Modules are listed, DO NOT regenerate or duplicate those completed modules—generate only the remaining modules needed for still-open gaps (plus a capstone if not yet completed).",
    "6. If a User Target Timeline is provided, align scope and estimatedTimeline accordingly.",
  ].join("\n");
  const stage3Prompt = [
    `Goal Type: ${input.goalType}`,
    `Goal Title: ${input.goalTitle}`,
    input.goalDescription
      ? `Goal Context: ${input.goalDescription}`
      : "Goal Context: (not provided)",
    input.targetTimeline
      ? `User Target Timeline: ${input.targetTimeline}`
      : "User Target Timeline: (auto-estimate)",
    "",
    "Current Learner Skill Rubric:",
    formatCurrentSkillsSummary(input.currentSkills),
    "",
    "Verified Gap Analysis (including focusAreas for existing skills):",
    JSON.stringify(gaps, null, 2),
    ...(webResearchSummary
      ? [
          "",
          "Live Web Search Findings (prefer these verified resources & canonical URLs):",
          webResearchSummary,
        ]
      : []),
    ...(sourcesListText
      ? ["", "Grounded Web Sources:", sourcesListText]
      : []),
    ...(existingProgressText ? ["", existingProgressText] : []),
  ].join("\n");

  logAgentInfo("llm.curriculum_plan.start", {
    model: modelId,
    webGrounded: webResearchSummary.length > 0,
    groundedSourcesCount: groundedSources.length,
    reasoning,
    timeoutMs: stage3TimeoutMs,
  });
  logAgentComm("REQUEST", "llm.curriculum_plan", {
    model: modelId,
    reasoning,
    temperature: 0.2,
    timeoutMs: stage3TimeoutMs,
    system: stage3System,
    prompt: stage3Prompt,
  });

  let stage3;
  try {
    stage3 = await executeWithRateLimit({
      label: "curriculum_plan",
      hardTimeoutMs: stage3TimeoutMs,
      onWait: async (waitInfo) => {
        await onProgress(
          formatPathWaitMessage(waitInfo, "curriculum design"),
          70
        );
      },
      run: (remainingMs) =>
        generateText({
          model,
          reasoning,
          temperature: 0.2,
          maxRetries: 0,
          timeout: {
            totalMs: remainingMs,
          },
          providerOptions: {
            google: {
              structuredOutputs: true,
            },
          },
          output: Output.object({
            schema: learningPathPlanSchema,
          }),
          system: stage3System,
          prompt: stage3Prompt,
        }),
    });
  } catch (error) {
    logAgentError("llm.curriculum_plan.error", error, {
      model: modelId,
      durationMs: Date.now() - stage3StartedAt,
    });
    throw error;
  }

  const stage3Usage = extractTokenUsage(stage3.usage);
  logAgentComm("RESPONSE", "llm.curriculum_plan", {
    model: modelId,
    durationMs: Date.now() - stage3StartedAt,
    finishReason: stage3.finishReason,
    warnings: stage3.warnings,
    usage: stage3Usage,
    output: stage3.output,
  });

  if (stage3.output.steps.length === 0) {
    throw new Error(
      "Curriculum planner returned no learning modules. Click Retry in Agent Activity to try again."
    );
  }

  const subStepsCount = stage3.output.steps.reduce(
    (sum, s) => sum + s.subSteps.length,
    0
  );
  logAgentInfo("llm.curriculum_plan.complete", {
    model: modelId,
    durationMs: Date.now() - stage3StartedAt,
    stepsCount: stage3.output.steps.length,
    subStepsCount,
    usage: stage3Usage,
  });

  await onProgress("Finalizing curriculum & resources...", 92);

  return assembleLearningPath(stage3.output, gaps, input.targetTimeline);
}
