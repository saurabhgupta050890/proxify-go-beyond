import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import {
  resolveCanonicalSkillName,
  resolveEnrichedParentName,
} from "@/lib/taxonomy";
import {
  type AgentJob,
  type AppStore,
  DEFAULT_SKILL_LEVEL,
  type GoalType,
  type LearningPath,
  type LearningPathStatus,
  type LearningResource,
  type LearningResourceType,
  type LearningStep,
  type LearningSubStep,
  type SkillEntry,
  type SkillGapItem,
  type SkillLevel,
  type SkillSource,
  normalizeSkillLevel,
} from "@/lib/types";

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");
const MAX_STORED_JOBS = 30;

const EMPTY_STORE: AppStore = {
  skills: [],
  paths: [],
  jobs: [],
};

const globalWithQueue = globalThis as typeof globalThis & {
  __goBeyondStoreQueue?: Promise<unknown>;
};

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const previous = globalWithQueue.__goBeyondStoreQueue ?? Promise.resolve();
  const next = previous.then(fn, fn);
  globalWithQueue.__goBeyondStoreQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

const VALID_RESOURCE_TYPES = new Set<LearningResourceType>([
  "doc",
  "tutorial",
  "video",
  "course",
  "article",
  "repo",
  "exercise",
]);

function normalizeResources(raw: unknown): LearningResource[] {
  if (!Array.isArray(raw)) return [];
  const normalized: LearningResource[] = [];

  for (const item of raw) {
    if (typeof item === "string") {
      const title = item.trim();
      if (title) normalized.push({ title });
    } else if (item && typeof item === "object") {
      const candidate = item as Partial<LearningResource>;
      const title =
        typeof candidate.title === "string" ? candidate.title.trim() : "";
      if (!title) continue;
      const url =
        typeof candidate.url === "string" && candidate.url.trim() !== ""
          ? candidate.url.trim()
          : undefined;
      const type =
        candidate.type && VALID_RESOURCE_TYPES.has(candidate.type)
          ? candidate.type
          : undefined;
      normalized.push({
        title,
        ...(url ? { url } : {}),
        ...(type ? { type } : {}),
      });
    }
  }

  return normalized;
}

async function readStoreUnlocked(): Promise<AppStore> {
  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<AppStore>;
    return {
      skills: Array.isArray(parsed.skills) ? parsed.skills : [],
      paths: Array.isArray(parsed.paths)
        ? parsed.paths.map((p) => ({
            ...p,
            steps: Array.isArray(p.steps)
              ? p.steps.map((s) => ({
                  ...s,
                  resources: normalizeResources(s.resources),
                  subSteps: Array.isArray(s.subSteps)
                    ? s.subSteps.map((sub) => ({
                        ...sub,
                        resources: normalizeResources(sub.resources),
                      }))
                    : [],
                }))
              : [],
          }))
        : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") {
      return { skills: [], paths: [], jobs: [] };
    }
    throw error;
  }
}

async function writeStoreUnlocked(store: AppStore): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = path.join(
    DATA_DIR,
    `store.${crypto.randomUUID()}.tmp`
  );
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tempPath, STORE_PATH);
}

async function mutateStore<T>(
  mutator: (store: AppStore) => Promise<T> | T
): Promise<T> {
  return runSerialized(async () => {
    const store = await readStoreUnlocked();
    const result = await mutator(store);
    await writeStoreUnlocked(store);
    return result;
  });
}

export async function readStore(): Promise<AppStore> {
  return runSerialized(() => readStoreUnlocked());
}

export interface UpsertSkillInput {
  name: string;
  level?: SkillLevel;
  source: SkillSource;
  notes?: string;
  parentName?: string | null;
  isFallbackLevel?: boolean;
}

export interface MergeSkillsResult {
  skills: SkillEntry[];
  added: SkillEntry[];
  updated: SkillEntry[];
  skipped: SkillEntry[];
  allAffectedIds: string[];
}

/**
 * Pure additive merge helper for skill upserts.
 * - Automated sources ("text", "resume") NEVER remove or lower existing rubric skills,
 *   but WILL upgrade an existing skill's level when a non-fallback extraction suggests a higher level.
 * - Manual additions ("manual") may raise or lower level and update notes on an existing skill.
 * - Canonicalizes names via skills.json aliases so "React" and "React.js" map identically.
 */
export function mergeSkillsIntoList(
  existingSkills: SkillEntry[],
  inputs: UpsertSkillInput[],
  now: string = new Date().toISOString()
): MergeSkillsResult {
  const nextSkills = existingSkills.map((entry) => ({ ...entry }));
  const added: SkillEntry[] = [];
  const updated: SkillEntry[] = [];
  const skipped: SkillEntry[] = [];
  const allAffectedIds: string[] = [];

  for (const input of inputs) {
    const { canonicalName, taxonomyMatch } = resolveCanonicalSkillName(input.name);
    if (!canonicalName) continue;

    const existing = nextSkills.find(
      (s) =>
        resolveCanonicalSkillName(s.name).canonicalName.toLowerCase() ===
        canonicalName.toLowerCase()
    );

    if (existing) {
      if (input.source === "manual") {
        let changed = false;
        if (input.level !== undefined) {
          existing.level = normalizeSkillLevel(input.level);
          changed = true;
        }
        if (input.notes !== undefined && input.notes.trim() !== "") {
          existing.notes = input.notes.trim();
          changed = true;
        }
        if (changed) {
          existing.updatedAt = now;
          updated.push(existing);
        } else {
          skipped.push(existing);
        }
      } else {
        // Additive upgrade-only rule for text/resume extraction:
        // never lower existing level, never overwrite existing notes/source,
        // and ignore uncertain fallback levels when comparing against existing level.
        const incomingLevel =
          input.level !== undefined ? normalizeSkillLevel(input.level) : null;
        if (
          incomingLevel !== null &&
          !input.isFallbackLevel &&
          incomingLevel > existing.level
        ) {
          existing.level = incomingLevel;
          existing.updatedAt = now;
          if (existing.notes.trim() === "" && input.notes?.trim()) {
            existing.notes = input.notes.trim();
          }
          updated.push(existing);
        } else {
          skipped.push(existing);
        }
      }
      allAffectedIds.push(existing.id);
    } else {
      const enrichedParent = taxonomyMatch
        ? taxonomyMatch.parentName
        : resolveEnrichedParentName(input.parentName);
      const safeParent =
        enrichedParent &&
        enrichedParent.toLowerCase() !== canonicalName.toLowerCase()
          ? enrichedParent
          : null;

      const entry: SkillEntry = {
        id: crypto.randomUUID(),
        name: canonicalName,
        taxonomyId: taxonomyMatch?.id ?? null,
        parentName: safeParent,
        level:
          input.level !== undefined
            ? normalizeSkillLevel(input.level)
            : DEFAULT_SKILL_LEVEL,
        source: input.source,
        notes: input.notes?.trim() ?? "",
        addedAt: now,
        updatedAt: now,
      };
      nextSkills.unshift(entry);
      added.push(entry);
      allAffectedIds.push(entry.id);
    }
  }

  return { skills: nextSkills, added, updated, skipped, allAffectedIds };
}

export async function upsertSkills(inputs: UpsertSkillInput[]): Promise<{
  added: SkillEntry[];
  updated: SkillEntry[];
  skipped: SkillEntry[];
  allAffectedIds: string[];
}> {
  return mutateStore((store) => {
    const merged = mergeSkillsIntoList(store.skills, inputs);
    store.skills = merged.skills;
    return {
      added: merged.added,
      updated: merged.updated,
      skipped: merged.skipped,
      allAffectedIds: merged.allAffectedIds,
    };
  });
}

export async function updateSkill(
  id: string,
  patch: { level?: SkillLevel; name?: string; notes?: string }
): Promise<SkillEntry | null> {
  return mutateStore((store) => {
    const skill = store.skills.find((item) => item.id === id);
    if (!skill) return null;

    if (patch.name !== undefined && patch.name.trim() !== "") {
      const { canonicalName, taxonomyMatch } = resolveCanonicalSkillName(
        patch.name
      );
      if (canonicalName) {
        skill.name = canonicalName;
        skill.taxonomyId = taxonomyMatch?.id ?? null;
        skill.parentName = taxonomyMatch?.parentName ?? null;
      }
    }
    if (patch.level !== undefined) {
      skill.level = normalizeSkillLevel(patch.level);
    }
    if (patch.notes !== undefined) {
      skill.notes = patch.notes;
    }
    skill.updatedAt = new Date().toISOString();
    return skill;
  });
}

export async function deleteSkill(id: string): Promise<boolean> {
  return mutateStore((store) => {
    const initialLen = store.skills.length;
    store.skills = store.skills.filter((item) => item.id !== id);
    return store.skills.length < initialLen;
  });
}

export async function clearSkills(): Promise<void> {
  return mutateStore((store) => {
    store.skills = [];
  });
}

export async function getLearningPaths(
  status?: LearningPathStatus
): Promise<LearningPath[]> {
  const store = await readStore();
  const paths = [...store.paths].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  if (!status) return paths;
  return paths.filter((p) => p.status === status);
}

export async function getLearningPathById(
  id: string
): Promise<LearningPath | null> {
  const store = await readStore();
  return store.paths.find((p) => p.id === id) ?? null;
}

export interface CreateLearningPathInput {
  goalTitle: string;
  goalDescription: string;
  goalType: GoalType;
  estimatedTimeline: string;
  notes?: string;
  gaps: SkillGapItem[];
  steps: LearningStep[];
  skillsSnapshotAt?: string;
}

export async function createLearningPath(
  input: CreateLearningPathInput
): Promise<LearningPath> {
  return mutateStore((store) => {
    const now = new Date().toISOString();
    const newPath: LearningPath = {
      id: crypto.randomUUID(),
      goalTitle: input.goalTitle.trim(),
      goalDescription: input.goalDescription.trim(),
      goalType: input.goalType,
      status: "active",
      estimatedTimeline: input.estimatedTimeline,
      notes: input.notes?.trim() ?? "",
      gaps: input.gaps,
      steps: input.steps,
      createdAt: now,
      updatedAt: now,
      skillsSnapshotAt: input.skillsSnapshotAt ?? now,
    };
    store.paths.unshift(newPath);
    return newPath;
  });
}

export async function refreshLearningPathContent(
  id: string,
  update: {
    estimatedTimeline: string;
    gaps: SkillGapItem[];
    steps: LearningStep[];
    skillsSnapshotAt?: string;
  }
): Promise<LearningPath | null> {
  return mutateStore((store) => {
    const target = store.paths.find((p) => p.id === id);
    if (!target) return null;

    const now = new Date().toISOString();
    target.estimatedTimeline = update.estimatedTimeline;
    target.gaps = update.gaps;
    target.steps = update.steps;
    target.lastRefreshedAt = now;
    target.skillsSnapshotAt = update.skillsSnapshotAt ?? now;
    target.updatedAt = now;
    return target;
  });
}

export async function updateLearningPath(
  id: string,
  patch: {
    status?: LearningPathStatus;
    notes?: string;
    estimatedTimeline?: string;
  }
): Promise<LearningPath | null> {
  return mutateStore((store) => {
    const target = store.paths.find((p) => p.id === id);
    if (!target) return null;

    if (patch.status !== undefined) {
      target.status = patch.status;
    }
    if (patch.notes !== undefined) {
      target.notes = patch.notes;
    }
    if (patch.estimatedTimeline !== undefined) {
      target.estimatedTimeline = patch.estimatedTimeline.trim();
    }
    target.updatedAt = new Date().toISOString();
    return target;
  });
}

export async function deleteLearningPath(id: string): Promise<boolean> {
  return mutateStore((store) => {
    const before = store.paths.length;
    store.paths = store.paths.filter((p) => p.id !== id);
    return store.paths.length < before;
  });
}

export async function updateLearningStep(
  pathId: string,
  stepId: string,
  patch: { done?: boolean; notes?: string }
): Promise<{ path: LearningPath; step: LearningStep } | null> {
  return mutateStore((store) => {
    const targetPath = store.paths.find((p) => p.id === pathId);
    if (!targetPath) return null;

    const step = targetPath.steps.find((s) => s.id === stepId);
    if (!step) return null;

    const now = new Date().toISOString();
    if (patch.done !== undefined) {
      step.done = patch.done;
      step.completedAt = patch.done ? now : null;
      if (Array.isArray(step.subSteps) && step.subSteps.length > 0) {
        for (const sub of step.subSteps) {
          sub.done = patch.done;
          sub.completedAt = patch.done ? now : null;
        }
      }
    }
    if (patch.notes !== undefined) {
      step.notes = patch.notes;
    }
    targetPath.updatedAt = now;
    return { path: targetPath, step };
  });
}

export async function updateLearningSubStep(
  pathId: string,
  stepId: string,
  subStepId: string,
  patch: { done?: boolean; notes?: string }
): Promise<{
  path: LearningPath;
  step: LearningStep;
  subStep: LearningSubStep;
} | null> {
  return mutateStore((store) => {
    const targetPath = store.paths.find((p) => p.id === pathId);
    if (!targetPath) return null;

    const step = targetPath.steps.find((s) => s.id === stepId);
    if (!step) return null;

    const subStep = (step.subSteps ?? []).find((sub) => sub.id === subStepId);
    if (!subStep) return null;

    const now = new Date().toISOString();
    if (patch.done !== undefined) {
      subStep.done = patch.done;
      subStep.completedAt = patch.done ? now : null;
      const allDone = step.subSteps.every((sub) => sub.done);
      step.done = allDone;
      step.completedAt = allDone ? now : null;
    }
    if (patch.notes !== undefined) {
      subStep.notes = patch.notes;
    }

    targetPath.updatedAt = now;
    return { path: targetPath, step, subStep };
  });
}

export async function getJobs(): Promise<AgentJob[]> {
  const store = await readStore();
  return [...store.jobs].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export async function getJobById(id: string): Promise<AgentJob | null> {
  const store = await readStore();
  return store.jobs.find((j) => j.id === id) ?? null;
}

export async function createJob(
  input: Omit<AgentJob, "id" | "createdAt" | "updatedAt">
): Promise<AgentJob> {
  return mutateStore((store) => {
    const now = new Date().toISOString();
    const job: AgentJob = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    store.jobs.unshift(job);

    // Keep all active jobs + up to MAX_STORED_JOBS finished jobs
    const active = store.jobs.filter(
      (j) => j.status === "queued" || j.status === "running"
    );
    const finished = store.jobs
      .filter((j) => j.status === "completed" || j.status === "failed")
      .slice(0, MAX_STORED_JOBS);
    store.jobs = [...active, ...finished].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    return job;
  });
}

export async function updateJob(
  id: string,
  patch: Partial<Omit<AgentJob, "id" | "createdAt">>
): Promise<AgentJob | null> {
  return mutateStore((store) => {
    const job = store.jobs.find((j) => j.id === id);
    if (!job) return null;

    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    return job;
  });
}

export async function dismissJob(id: string): Promise<boolean> {
  return mutateStore((store) => {
    const before = store.jobs.length;
    store.jobs = store.jobs.filter((j) => j.id !== id);
    return store.jobs.length < before;
  });
}

export { EMPTY_STORE };
