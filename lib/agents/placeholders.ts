import crypto from "node:crypto";

import {
  type TaxonomySkill,
  getRelatedSkills,
} from "@/lib/taxonomy";
import {
  DEFAULT_SKILL_LEVEL,
  type GoalType,
  type LearningResource,
  type LearningStep,
  type LearningSubStep,
  SKILL_LEVEL_META,
  type SkillEntry,
  type SkillGapItem,
  type SkillLevel,
  type SkillSource,
} from "@/lib/types";

export type AgentProgressCallback = (
  stage: string,
  progress: number
) => Promise<void> | void;

export interface ExtractedSkillCandidate {
  name: string;
  level: SkillLevel;
  source: SkillSource;
  notes?: string;
}

export interface ResumeFileInput {
  name: string;
  mimeType: string;
  size: number;
  textContent?: string;
}

export interface GenerateLearningPathInput {
  goalTitle: string;
  goalDescription: string;
  goalType: GoalType;
  targetTimeline?: string;
  currentSkills: SkillEntry[];
  taxonomy: TaxonomySkill[];
}

export interface GeneratedLearningPathOutput {
  estimatedTimeline: string;
  gaps: SkillGapItem[];
  steps: LearningStep[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSkillAliases(skillName: string): string[] {
  const aliases = [skillName];
  if (skillName.endsWith(".js")) {
    aliases.push(skillName.slice(0, -3));
  }
  if (skillName === "AWS") aliases.push("Amazon Web Services");
  if (skillName === "GCP") aliases.push("Google Cloud");
  if (skillName === "Kubernetes") aliases.push("K8s");
  if (skillName === "PostgreSQL") aliases.push("Postgres");
  if (skillName === "JavaScript") aliases.push("JS");
  if (skillName === "TypeScript") aliases.push("TS");
  return aliases;
}

function inferLevelFromContext(text: string, matchIndex: number): SkillLevel {
  const start = Math.max(0, matchIndex - 50);
  const end = Math.min(text.length, matchIndex + 60);
  const windowText = text.slice(start, end).toLowerCase();

  if (/\b(expert|architect|staff|principal|mastery|deep)\b/.test(windowText)) {
    return 5;
  }
  if (/\b(senior|advanced|strong|proficient|fluent|5\+ years|4\+ years)\b/.test(windowText)) {
    return 4;
  }
  if (/\b(beginner|basic|familiar|exposure|junior|some)\b/.test(windowText)) {
    return 2;
  }
  if (/\b(novice|learning|starting|introductory)\b/.test(windowText)) {
    return 1;
  }
  return DEFAULT_SKILL_LEVEL;
}

function matchSkillsInText(
  text: string,
  taxonomy: TaxonomySkill[],
  source: SkillSource
): ExtractedSkillCandidate[] {
  const found = new Map<string, ExtractedSkillCandidate>();

  for (const skill of taxonomy) {
    const aliases = buildSkillAliases(skill.name);
    for (const alias of aliases) {
      // Short aliases like JS/TS or symbols like C# / .NET need careful boundaries
      const pattern = new RegExp(
        `(?:^|[^a-zA-Z0-9+#.])${escapeRegExp(alias)}(?:$|[^a-zA-Z0-9+#])`,
        "i"
      );
      const match = pattern.exec(text);
      if (match) {
        if (!found.has(skill.name)) {
          found.set(skill.name, {
            name: skill.name,
            level: inferLevelFromContext(text, match.index),
            source,
          });
        }
        break;
      }
    }
  }

  return Array.from(found.values());
}

/**
 * Placeholder Agent: Extracts skills from free-form text or pasted resume content.
 * Swap this implementation with an LLM/agent call without changing the API or job runner.
 */
export async function extractSkillsFromTextAgent(
  text: string,
  taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback
): Promise<ExtractedSkillCandidate[]> {
  await onProgress("Tokenizing skill description...", 25);
  await sleep(650);

  await onProgress("Matching skills against taxonomy...", 65);
  const matched = matchSkillsInText(text, taxonomy, "text");
  await sleep(750);

  await onProgress("Estimating baseline proficiency levels...", 90);
  await sleep(550);

  if (matched.length > 0) {
    return matched;
  }

  // Fallback placeholder extraction if free-form text has no exact taxonomy names
  const fallbackNames = ["JavaScript", "SQL", "Git"];
  return fallbackNames
    .filter((name) => taxonomy.some((t) => t.name === name))
    .map((name) => ({
      name,
      level: DEFAULT_SKILL_LEVEL,
      source: "text" as const,
      notes: "Suggested by placeholder text extraction agent",
    }));
}

/**
 * Placeholder Agent: Extracts skills from an uploaded resume (.pdf, .doc, .docx, .md, .txt).
 * Swap this implementation with a document parser + LLM agent call later.
 */
export async function extractSkillsFromResumeAgent(
  file: ResumeFileInput,
  taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback
): Promise<ExtractedSkillCandidate[]> {
  await onProgress(`Reading ${file.name}...`, 20);
  await sleep(700);

  await onProgress("Extracting technical skills & experience...", 60);
  await sleep(900);

  let matched: ExtractedSkillCandidate[] = [];
  if (file.textContent && file.textContent.trim().length > 0) {
    matched = matchSkillsInText(file.textContent, taxonomy, "resume");
  } else {
    // Also inspect filename tokens for binary placeholder simulation (.pdf/.doc/.docx)
    matched = matchSkillsInText(file.name.replace(/[_-]/g, " "), taxonomy, "resume");
  }

  await onProgress("Mapping extracted skills to rubric levels...", 90);
  await sleep(600);

  if (matched.length > 0) {
    return matched;
  }

  // Curated placeholder extraction for binary resumes (.pdf / .doc / .docx)
  const curatedFallback = [
    "TypeScript",
    "React.js",
    "Node.js",
    "PostgreSQL",
    "Docker",
    "Git",
  ];
  return curatedFallback
    .filter((name) => taxonomy.some((t) => t.name === name))
    .map((name) => ({
      name,
      level: DEFAULT_SKILL_LEVEL,
      source: "resume" as const,
      notes: `Extracted from ${file.name} (placeholder agent)`,
    }));
}

const GOAL_TYPE_SEED_SKILLS: Record<GoalType, string[]> = {
  project: ["TypeScript", "Next.js", "PostgreSQL", "Docker", "Git"],
  skill: ["Docker", "Kubernetes", "AWS", "CI/CD"],
  role: ["System Design", "TypeScript", "PostgreSQL", "Docker", "AWS", "DevOps"],
  stack: ["Rust", "PostgreSQL", "Docker", "REST API", "GraphQL"],
};

function selectTargetSkills(
  input: GenerateLearningPathInput
): Array<{ name: string; taxonomyId: number | null; requiredLevel: SkillLevel; rationale: string }> {
  const combinedGoalText = `${input.goalTitle} ${input.goalDescription}`;
  const mentioned = matchSkillsInText(combinedGoalText, input.taxonomy, "manual");
  const targets = new Map<
    string,
    { name: string; taxonomyId: number | null; requiredLevel: SkillLevel; rationale: string }
  >();

  // 1. Skills explicitly mentioned in the goal get high target proficiency
  for (const item of mentioned) {
    const tax = input.taxonomy.find((t) => t.name === item.name) ?? null;
    const existing = input.currentSkills.find(
      (s) => s.name.toLowerCase() === item.name.toLowerCase()
    );
    const requiredLevel: SkillLevel = existing
      ? (Math.min(5, Math.max(4, existing.level + 1)) as SkillLevel)
      : 4;
    targets.set(item.name, {
      name: item.name,
      taxonomyId: tax?.id ?? null,
      requiredLevel,
      rationale: `Core requirement explicitly referenced in your ${input.goalType} goal.`,
    });

    if (tax) {
      for (const rel of getRelatedSkills(tax.id).slice(0, 2)) {
        if (!targets.has(rel.name) && targets.size < 6) {
          targets.set(rel.name, {
            name: rel.name,
            taxonomyId: rel.id,
            requiredLevel: 3,
            rationale: `Closely connected to ${tax.name} in the skill taxonomy.`,
          });
        }
      }
    }
  }

  // 2. Include 1-2 of the user's current skills that need leveling up for this goal
  for (const current of input.currentSkills) {
    if (targets.size >= 6) break;
    if (!targets.has(current.name) && current.level < 5) {
      const bumpedLevel = Math.min(5, current.level + 1) as SkillLevel;
      targets.set(current.name, {
        name: current.name,
        taxonomyId: current.taxonomyId,
        requiredLevel: bumpedLevel,
        rationale: `Level up existing ${current.name} fluency to support "${input.goalTitle}".`,
      });
    }
  }

  // 3. Fill remaining slots with goal-type ecosystem skills not yet in user's rubric
  const seeds = GOAL_TYPE_SEED_SKILLS[input.goalType];
  for (const seedName of seeds) {
    if (targets.size >= 6) break;
    if (!targets.has(seedName)) {
      const tax = input.taxonomy.find((t) => t.name === seedName) ?? null;
      targets.set(seedName, {
        name: seedName,
        taxonomyId: tax?.id ?? null,
        requiredLevel: 3,
        rationale: `Recommended foundational skill for ${input.goalType} upskilling.`,
      });
    }
  }

  // 4. Guarantee at least one missing skill from taxonomy if user already had all seeds
  const hasMissing = Array.from(targets.values()).some(
    (t) =>
      !input.currentSkills.some(
        (s) => s.name.toLowerCase() === t.name.toLowerCase()
      )
  );
  if (!hasMissing) {
    const unseen = input.taxonomy.find(
      (t) =>
        !input.currentSkills.some(
          (s) => s.name.toLowerCase() === t.name.toLowerCase()
        ) && !targets.has(t.name)
    );
    if (unseen) {
      targets.set(unseen.name, {
        name: unseen.name,
        taxonomyId: unseen.id,
        requiredLevel: 3,
        rationale: `Broadens capability beyond your current rubric for "${input.goalTitle}".`,
      });
    }
  }

  return Array.from(targets.values()).slice(0, 6);
}

function getSkillDocResource(skillName: string): LearningResource {
  const query = encodeURIComponent(`${skillName} official documentation`);
  return {
    title: `${skillName} official documentation & guides`,
    url: `https://duckduckgo.com/?q=${query}`,
    type: "doc",
  };
}

function buildSubSteps(
  kind: "missing" | "integration" | "level_up" | "capstone",
  skillName: string,
  goalTitle: string
): LearningSubStep[] {
  if (kind === "missing") {
    return [
      {
        id: crypto.randomUUID(),
        order: 1,
        title: `Study ${skillName} core concepts & mental models`,
        description: `Read documentation and understand idiomatic patterns in ${skillName}.`,
        estimatedHours: 2,
        done: false,
        completedAt: null,
        notes: "",
        resources: [getSkillDocResource(skillName)],
      },
      {
        id: crypto.randomUUID(),
        order: 2,
        title: `Build a focused ${skillName} sandbox exercise`,
        description: `Implement a small standalone prototype to practice syntax and APIs.`,
        estimatedHours: 2,
        done: false,
        completedAt: null,
        notes: "",
        resources: [
          {
            title: `Create a minimal ${skillName} starter repo`,
            type: "exercise",
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        order: 3,
        title: `Verify ${skillName} edge cases & basic tests`,
        description: `Write validation checks and summarize key gotchas in your notes.`,
        estimatedHours: 2,
        done: false,
        completedAt: null,
        notes: "",
        resources: [],
      },
    ];
  }

  if (kind === "integration") {
    return [
      {
        id: crypto.randomUUID(),
        order: 1,
        title: `Wire ${skillName} into an end-to-end slice`,
        description: `Connect ${skillName} with error handling aligned to "${goalTitle}".`,
        estimatedHours: 3,
        done: false,
        completedAt: null,
        notes: "",
        resources: [
          {
            title: `${skillName} integration patterns`,
            url: `https://duckduckgo.com/?q=${encodeURIComponent(`${skillName} best practices`)}`,
            type: "article",
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        order: 2,
        title: `Add integration tests & review anti-patterns`,
        description: `Verify failure modes and inspect performance characteristics.`,
        estimatedHours: 3,
        done: false,
        completedAt: null,
        notes: "",
        resources: [],
      },
    ];
  }

  if (kind === "level_up") {
    return [
      {
        id: crypto.randomUUID(),
        order: 1,
        title: `Audit your current ${skillName} habits & gaps`,
        description: `Identify bottlenecks or missing advanced patterns in past ${skillName} work.`,
        estimatedHours: 2,
        done: false,
        completedAt: null,
        notes: "",
        resources: [],
      },
      {
        id: crypto.randomUUID(),
        order: 2,
        title: `Practice advanced ${skillName} architecture & tuning`,
        description: `Apply concurrency, caching, profiling, or reliability best practices.`,
        estimatedHours: 3,
        done: false,
        completedAt: null,
        notes: "",
        resources: [
          {
            title: `Advanced ${skillName} performance & architecture guide`,
            url: `https://duckduckgo.com/?q=${encodeURIComponent(`${skillName} performance optimization`)}`,
            type: "doc",
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        order: 3,
        title: `Refactor & benchmark an existing ${skillName} workflow`,
        description: `Measure before/after improvements and document lessons learned.`,
        estimatedHours: 2,
        done: false,
        completedAt: null,
        notes: "",
        resources: [
          {
            title: `Benchmark before/after latency or throughput`,
            type: "exercise",
          },
        ],
      },
    ];
  }

  return [
    {
      id: crypto.randomUUID(),
      order: 1,
      title: `Design architecture & success checklist for "${goalTitle}"`,
      description: `Outline scope, dependencies, and verification criteria.`,
      estimatedHours: 2,
      done: false,
      completedAt: null,
      notes: "",
      resources: [],
    },
    {
      id: crypto.randomUUID(),
      order: 2,
      title: `Implement and verify end-to-end deliverable`,
      description: `Ship the complete solution and validate all edge cases.`,
      estimatedHours: 4,
      done: false,
      completedAt: null,
      notes: "",
      resources: [
        {
          title: `End-to-end verification & deployment checklist`,
          type: "exercise",
        },
      ],
    },
    {
      id: crypto.randomUUID(),
      order: 3,
      title: `Run retrospective & update your skill rubric`,
      description: `Promote leveled-up skills in your rubric based on delivered work.`,
      estimatedHours: 2,
      done: false,
      completedAt: null,
      notes: "",
      resources: [],
    },
  ];
}

/**
 * Placeholder Agent: Runs gap analysis against the user's skill rubric and generates
 * a granular step-by-step learning path.
 */
export async function generateLearningPathAgent(
  input: GenerateLearningPathInput,
  onProgress: AgentProgressCallback
): Promise<GeneratedLearningPathOutput> {
  await onProgress("Analyzing your current skill rubric...", 20);
  await sleep(850);

  await onProgress("Running gap analysis against target goal...", 55);
  const targets = selectTargetSkills(input);
  const gaps: SkillGapItem[] = targets.map((target) => {
    const existing = input.currentSkills.find(
      (s) => s.name.toLowerCase() === target.name.toLowerCase()
    );
    const currentLevel = existing?.level ?? 0;
    const gapDelta = Math.max(0, target.requiredLevel - currentLevel);
    const status =
      currentLevel === 0
        ? "missing"
        : currentLevel < target.requiredLevel
          ? "needs_level_up"
          : "met";

    return {
      skillName: target.name,
      taxonomyId: target.taxonomyId,
      currentLevel,
      requiredLevel: target.requiredLevel,
      gapDelta,
      status,
      rationale: target.rationale,
    };
  });
  await sleep(1050);

  await onProgress("Structuring granular learning steps...", 85);
  await sleep(950);

  // Order actionable gaps: missing skills first, then level-up gaps
  const actionableGaps = [
    ...gaps.filter((g) => g.status === "missing"),
    ...gaps.filter((g) => g.status === "needs_level_up"),
  ];

  const steps: LearningStep[] = [];
  let order = 1;

  for (const gap of actionableGaps) {
    const targetMeta = SKILL_LEVEL_META[gap.requiredLevel];
    if (gap.status === "missing") {
      steps.push({
        id: crypto.randomUUID(),
        order: order++,
        title: `Establish core foundations in ${gap.skillName}`,
        description: `Learn syntax, core mental models, and idiomatic patterns for ${gap.skillName} to move from zero to ${targetMeta.label} (${gap.requiredLevel}/5).`,
        targetSkill: gap.skillName,
        targetLevel: gap.requiredLevel,
        estimatedHours: 4 + gap.gapDelta * 2,
        resources: [
          getSkillDocResource(gap.skillName),
          {
            title: `Build a small isolated sandbox exercise using ${gap.skillName}`,
            type: "exercise",
          },
        ],
        subSteps: buildSubSteps("missing", gap.skillName, input.goalTitle),
        done: false,
        completedAt: null,
        notes: "",
      });

      if (gap.requiredLevel >= 4 && steps.length < 7) {
        steps.push({
          id: crypto.randomUUID(),
          order: order++,
          title: `Apply ${gap.skillName} in a realistic integration slice`,
          description: `Practice error handling, testing, and production trade-offs in ${gap.skillName} aligned with "${input.goalTitle}".`,
          targetSkill: gap.skillName,
          targetLevel: gap.requiredLevel,
          estimatedHours: 6,
          resources: [
            {
              title: `Implement an end-to-end feature slice with tests`,
              type: "exercise",
            },
            {
              title: `Review common ${gap.skillName} anti-patterns and debugging workflows`,
              url: `https://duckduckgo.com/?q=${encodeURIComponent(`${gap.skillName} anti-patterns`)}`,
              type: "article",
            },
          ],
          subSteps: buildSubSteps("integration", gap.skillName, input.goalTitle),
          done: false,
          completedAt: null,
          notes: "",
        });
      }
    } else {
      const currentLabel =
        SKILL_LEVEL_META[gap.currentLevel as SkillLevel]?.label ?? "Current";
      steps.push({
        id: crypto.randomUUID(),
        order: order++,
        title: `Level up ${gap.skillName}: ${currentLabel} → ${targetMeta.label}`,
        description: `Close the +${gap.gapDelta} proficiency gap in ${gap.skillName} by focusing on intermediate/advanced patterns, performance, and reliability.`,
        targetSkill: gap.skillName,
        targetLevel: gap.requiredLevel,
        estimatedHours: 4 + gap.gapDelta * 3,
        resources: [
          {
            title: `Deep-dive into ${gap.skillName} architecture & optimization patterns`,
            url: `https://duckduckgo.com/?q=${encodeURIComponent(`${gap.skillName} architecture best practices`)}`,
            type: "doc",
          },
          {
            title: `Refactor or benchmark an existing workflow using ${gap.skillName}`,
            type: "exercise",
          },
        ],
        subSteps: buildSubSteps("level_up", gap.skillName, input.goalTitle),
        done: false,
        completedAt: null,
        notes: "",
      });
    }
  }

  // Final applied capstone step
  const primaryTarget = targets[0]?.name ?? input.goalTitle;
  const primaryLevel = targets[0]?.requiredLevel ?? 4;
  steps.push({
    id: crypto.randomUUID(),
    order: order++,
    title: `Capstone milestone: Ship "${input.goalTitle}"`,
    description: `Synthesize all target skills into a complete ${input.goalType} deliverable, validate edge cases, and document key learnings.`,
    targetSkill: primaryTarget,
    targetLevel: primaryLevel,
    estimatedHours: 8,
    resources: [
      {
        title: `Create a checklist covering architecture, verification, and edge cases`,
        type: "exercise",
      },
      {
        title: `Write a brief retrospective capturing what changed in your skill rubric`,
        type: "exercise",
      },
    ],
    subSteps: buildSubSteps("capstone", primaryTarget, input.goalTitle),
    done: false,
    completedAt: null,
    notes: "",
  });

  const totalHours = steps.reduce((sum, s) => sum + s.estimatedHours, 0);
  const estimatedWeeks = Math.max(1, Math.ceil(totalHours / 8));
  const estimatedTimeline =
    input.targetTimeline && input.targetTimeline.trim() !== ""
      ? input.targetTimeline.trim()
      : `${estimatedWeeks} week${estimatedWeeks === 1 ? "" : "s"} (~${totalHours} hrs)`;

  return {
    estimatedTimeline,
    gaps,
    steps,
  };
}
