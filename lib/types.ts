export type SkillLevel = 1 | 2 | 3 | 4 | 5;

export const DEFAULT_SKILL_LEVEL: SkillLevel = 3;

export const SKILL_LEVEL_META: Record<
  SkillLevel,
  { label: string; shortLabel: string; description: string }
> = {
  1: {
    label: "Novice",
    shortLabel: "1 · Novice",
    description: "Just starting out with foundational concepts",
  },
  2: {
    label: "Beginner",
    shortLabel: "2 · Beginner",
    description: "Can follow tutorials and build basic tasks",
  },
  3: {
    label: "Intermediate",
    shortLabel: "3 · Intermediate",
    description: "Comfortable building production features independently",
  },
  4: {
    label: "Advanced",
    shortLabel: "4 · Advanced",
    description: "Deep practical fluency, optimization, and debugging",
  },
  5: {
    label: "Expert",
    shortLabel: "5 · Expert",
    description: "Architects systems, mentors others, handles edge cases",
  },
};

export const SKILL_LEVEL_ITEMS = (
  [1, 2, 3, 4, 5] as SkillLevel[]
).map((level) => ({
  value: String(level),
  label: `${level} · ${SKILL_LEVEL_META[level].label}`,
}));

export function isValidSkillLevel(val: unknown): val is SkillLevel {
  return (
    typeof val === "number" &&
    Number.isInteger(val) &&
    val >= 1 &&
    val <= 5
  );
}

export function normalizeSkillLevel(val: unknown): SkillLevel {
  const num = typeof val === "string" ? Number(val) : val;
  if (isValidSkillLevel(num)) {
    return num;
  }
  return DEFAULT_SKILL_LEVEL;
}

export type SkillSource = "manual" | "text" | "resume";

export interface SkillEntry {
  id: string;
  name: string;
  taxonomyId: number | null;
  parentName: string | null;
  level: SkillLevel;
  source: SkillSource;
  notes: string;
  addedAt: string;
  updatedAt: string;
}

export type GoalType = "project" | "skill" | "role" | "stack";

export const GOAL_TYPE_META: Record<
  GoalType,
  { label: string; description: string; placeholder: string }
> = {
  project: {
    label: "Project",
    description: "Deliver a specific product, system, or milestone",
    placeholder: "e.g., Build a real-time collaborative analytics dashboard",
  },
  skill: {
    label: "Skill",
    description: "Master a targeted capability or technology",
    placeholder: "e.g., Distributed caching & performance tuning with Redis",
  },
  role: {
    label: "Role",
    description: "Prepare for a new engineering or leadership role",
    placeholder: "e.g., Staff Full-Stack Platform Engineer",
  },
  stack: {
    label: "Stack",
    description: "Transition into an unfamiliar technology ecosystem",
    placeholder: "e.g., Rust + WebAssembly + PostgreSQL backend stack",
  },
};

export type LearningPathStatus = "active" | "paused" | "completed";

export type SkillGapStatus = "missing" | "needs_level_up" | "met";

export interface SkillGapItem {
  skillName: string;
  taxonomyId: number | null;
  currentLevel: number;
  requiredLevel: SkillLevel;
  gapDelta: number;
  status: SkillGapStatus;
  rationale: string;
  focusAreas?: string[];
}

export type LearningResourceType =
  | "doc"
  | "tutorial"
  | "video"
  | "course"
  | "article"
  | "repo"
  | "exercise";

export interface LearningResource {
  title: string;
  url?: string;
  type?: LearningResourceType;
}

export interface LearningSubStep {
  id: string;
  order: number;
  title: string;
  description?: string;
  estimatedHours?: number;
  done: boolean;
  completedAt: string | null;
  notes: string;
  resources: LearningResource[];
}

export interface LearningStep {
  id: string;
  order: number;
  title: string;
  description: string;
  targetSkill: string;
  targetLevel: SkillLevel;
  estimatedHours: number;
  resources: LearningResource[];
  subSteps: LearningSubStep[];
  done: boolean;
  completedAt: string | null;
  notes: string;
}

export interface LearningPath {
  id: string;
  goalTitle: string;
  goalDescription: string;
  goalType: GoalType;
  status: LearningPathStatus;
  estimatedTimeline: string;
  notes: string;
  gaps: SkillGapItem[];
  steps: LearningStep[];
  createdAt: string;
  updatedAt: string;
  lastRefreshedAt?: string;
  skillsSnapshotAt?: string;
}

export type AgentJobType =
  | "extract_text"
  | "extract_resume"
  | "generate_path"
  | "refresh_path";

export type AgentJobStatus = "queued" | "running" | "completed" | "failed";

export interface ExtractionChunkItemCheckpoint {
  name: string;
  level: number | null;
  levelConfidence: "high" | "medium" | "low";
  relatedTaxonomyParent: string | null;
  evidence: string;
}

export interface ExtractionJobCheckpoint {
  kind: "extraction";
  chunksCount: number;
  completedChunks: Record<string, ExtractionChunkItemCheckpoint[]>;
}

export interface LearningPathJobCheckpoint {
  kind: "learning_path";
  gaps?: SkillGapItem[];
  webResearchDone?: boolean;
  webResearchSummary?: string;
  groundedSources?: Array<{ title: string; url?: string }>;
}

export type AgentJobCheckpoint =
  | ExtractionJobCheckpoint
  | LearningPathJobCheckpoint;

export interface AgentJob {
  id: string;
  type: AgentJobType;
  status: AgentJobStatus;
  stage: string;
  progress: number;
  label: string;
  resultSummary?: string;
  resultPathId?: string;
  extractedSkillIds?: string[];
  error?: string;
  retryPayload?: Record<string, unknown>;
  checkpoint?: AgentJobCheckpoint;
  createdAt: string;
  updatedAt: string;
}

export interface AppStore {
  skills: SkillEntry[];
  paths: LearningPath[];
  jobs: AgentJob[];
}

export function computePathProgress(path: LearningPath): {
  completed: number;
  total: number;
  percent: number;
  completedModules: number;
  totalModules: number;
} {
  const totalModules = path.steps.length;
  const completedModules = path.steps.filter((step) => step.done).length;

  if (totalModules === 0) {
    return {
      completed: 0,
      total: 0,
      percent: 0,
      completedModules: 0,
      totalModules: 0,
    };
  }

  let completed = 0;
  let total = 0;

  for (const step of path.steps) {
    const subs = step.subSteps ?? [];
    if (subs.length > 0) {
      total += subs.length;
      completed += subs.filter((sub) => sub.done).length;
    } else {
      total += 1;
      if (step.done) completed += 1;
    }
  }

  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return {
    completed,
    total,
    percent,
    completedModules,
    totalModules,
  };
}
