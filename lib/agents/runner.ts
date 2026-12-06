import { formatAgentError } from "@/lib/agents/errors";
import {
  extractSkillsFromResumeAgent,
  extractSkillsFromTextAgent,
} from "@/lib/agents/extract-skills";
import {
  generateLearningPathAgent,
  mergeRefreshedSteps,
} from "@/lib/agents/generate-path";
import { logAgentError, logAgentInfo } from "@/lib/agents/logger";
import { type ResumeFileInput } from "@/lib/agents/types";
import {
  createJob,
  createLearningPath,
  getJobById,
  readStore,
  refreshLearningPathContent,
  updateJob,
  upsertSkills,
} from "@/lib/store";
import { getTaxonomySkills } from "@/lib/taxonomy";
import { type AgentJob, type GoalType, type SkillEntry } from "@/lib/types";

export type BackgroundScheduler = (task: () => Promise<void>) => void;

const defaultScheduler: BackgroundScheduler = (task) => {
  void task();
};

function formatExtractionSummary(
  addedCount: number,
  updatedCount: number,
  skippedCount: number,
  sourceLabel?: string
): string {
  const fromSuffix = sourceLabel ? ` from ${sourceLabel}` : "";
  const unchangedSuffix =
    skippedCount > 0 ? ` (${skippedCount} already in your rubric)` : "";

  if (addedCount > 0 && updatedCount > 0) {
    return `Added ${addedCount} new skill${addedCount === 1 ? "" : "s"} and upgraded ${updatedCount} skill${updatedCount === 1 ? "" : "s"}${fromSuffix}${unchangedSuffix}`;
  }
  if (addedCount > 0) {
    return `Added ${addedCount} new skill${addedCount === 1 ? "" : "s"}${fromSuffix}${skippedCount > 0 ? unchangedSuffix : " to your rubric"}`;
  }
  if (updatedCount > 0) {
    return `Upgraded ${updatedCount} existing skill${updatedCount === 1 ? "" : "s"}${fromSuffix}${unchangedSuffix}`;
  }
  if (skippedCount > 0) {
    return `No new skills added (${skippedCount} already in your rubric)`;
  }
  return `No real-world skills found${sourceLabel ? ` in ${sourceLabel}` : " in the provided input"}`;
}

async function runTextExtractionJob(jobId: string, text: string): Promise<void> {
  const startedAt = Date.now();
  logAgentInfo("job.start", { jobId, type: "extract_text" });

  try {
    await updateJob(jobId, {
      status: "running",
      stage: "Starting skill extraction agent...",
      progress: 10,
    });

    const existingJob = await getJobById(jobId);
    const savedCheckpoint =
      existingJob?.checkpoint?.kind === "extraction"
        ? existingJob.checkpoint
        : undefined;

    const store = await readStore();
    const taxonomy = getTaxonomySkills();
    const candidates = await extractSkillsFromTextAgent(
      text,
      taxonomy,
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      },
      store.skills,
      {
        checkpoint: savedCheckpoint,
        onCheckpoint: async (checkpoint) => {
          await updateJob(jobId, { checkpoint });
        },
      }
    );

    const { added, updated, skipped } = await upsertSkills(candidates);

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      checkpoint: undefined,
      extractedSkillIds: [
        ...added.map((s) => s.id),
        ...updated.map((s) => s.id),
      ],
      resultSummary: formatExtractionSummary(
        added.length,
        updated.length,
        skipped.length
      ),
    });

    logAgentInfo("job.complete", {
      jobId,
      type: "extract_text",
      durationMs: Date.now() - startedAt,
      added: added.length,
      upgraded: updated.length,
      skipped: skipped.length,
    });
  } catch (error) {
    logAgentError("job.failed", error, {
      jobId,
      type: "extract_text",
      durationMs: Date.now() - startedAt,
    });
    await updateJob(jobId, {
      status: "failed",
      stage: "Extraction failed",
      error: formatAgentError(error),
    });
  }
}

async function runResumeExtractionJob(
  jobId: string,
  file: ResumeFileInput
): Promise<void> {
  const startedAt = Date.now();
  logAgentInfo("job.start", {
    jobId,
    type: "extract_resume",
    fileName: file.name,
  });

  try {
    await updateJob(jobId, {
      status: "running",
      stage: `Preparing ${file.name} Markdown...`,
      progress: 10,
    });

    if (!file.textContent || !file.textContent.trim()) {
      throw new Error(
        `No readable Markdown text available for ${file.name}. Please re-upload the file.`
      );
    }

    const existingJob = await getJobById(jobId);
    const savedCheckpoint =
      existingJob?.checkpoint?.kind === "extraction"
        ? existingJob.checkpoint
        : undefined;

    const store = await readStore();
    const taxonomy = getTaxonomySkills();
    const candidates = await extractSkillsFromResumeAgent(
      file,
      taxonomy,
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      },
      store.skills,
      {
        checkpoint: savedCheckpoint,
        onCheckpoint: async (checkpoint) => {
          await updateJob(jobId, { checkpoint });
        },
      }
    );

    const { added, updated, skipped } = await upsertSkills(candidates);

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      checkpoint: undefined,
      extractedSkillIds: [
        ...added.map((s) => s.id),
        ...updated.map((s) => s.id),
      ],
      resultSummary: formatExtractionSummary(
        added.length,
        updated.length,
        skipped.length,
        file.name
      ),
    });

    logAgentInfo("job.complete", {
      jobId,
      type: "extract_resume",
      fileName: file.name,
      durationMs: Date.now() - startedAt,
      added: added.length,
      upgraded: updated.length,
      skipped: skipped.length,
    });
  } catch (error) {
    logAgentError("job.failed", error, {
      jobId,
      type: "extract_resume",
      fileName: file.name,
      durationMs: Date.now() - startedAt,
    });
    await updateJob(jobId, {
      status: "failed",
      stage: "Resume extraction failed",
      error: formatAgentError(error),
    });
  }
}

function getLatestSkillsTimestamp(skills: SkillEntry[]): string {
  let latest = "";
  for (const skill of skills) {
    if (skill.updatedAt > latest) {
      latest = skill.updatedAt;
    }
  }
  return latest || new Date().toISOString();
}

async function runLearningPathJob(
  jobId: string,
  goalInput: {
    goalTitle: string;
    goalDescription: string;
    goalType: GoalType;
    targetTimeline?: string;
  }
): Promise<void> {
  const startedAt = Date.now();
  logAgentInfo("job.start", {
    jobId,
    type: "generate_path",
    goalType: goalInput.goalType,
  });

  try {
    await updateJob(jobId, {
      status: "running",
      stage: "Initializing gap analysis agent...",
      progress: 10,
    });

    const store = await readStore();
    if (store.skills.length === 0) {
      throw new Error(
        "Add at least one skill to your rubric before creating a learning path."
      );
    }

    const existingJob = await getJobById(jobId);
    const savedCheckpoint =
      existingJob?.checkpoint?.kind === "learning_path"
        ? existingJob.checkpoint
        : undefined;

    const skillsSnapshotAt = getLatestSkillsTimestamp(store.skills);
    const taxonomy = getTaxonomySkills();
    const generated = await generateLearningPathAgent(
      {
        ...goalInput,
        currentSkills: store.skills,
        taxonomy,
        checkpoint: savedCheckpoint,
        onCheckpoint: async (checkpoint) => {
          await updateJob(jobId, { checkpoint });
        },
      },
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      }
    );

    const createdPath = await createLearningPath({
      goalTitle: goalInput.goalTitle,
      goalDescription: goalInput.goalDescription,
      goalType: goalInput.goalType,
      estimatedTimeline: generated.estimatedTimeline,
      gaps: generated.gaps,
      steps: generated.steps,
      skillsSnapshotAt,
    });

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      checkpoint: undefined,
      resultPathId: createdPath.id,
      resultSummary: `Built ${createdPath.steps.length}-step path for "${createdPath.goalTitle}"`,
    });

    logAgentInfo("job.complete", {
      jobId,
      type: "generate_path",
      pathId: createdPath.id,
      stepsCount: createdPath.steps.length,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    logAgentError("job.failed", error, {
      jobId,
      type: "generate_path",
      durationMs: Date.now() - startedAt,
    });
    await updateJob(jobId, {
      status: "failed",
      stage: "Learning path generation failed",
      error: formatAgentError(error),
    });
  }
}

async function runRefreshLearningPathJob(
  jobId: string,
  pathId: string
): Promise<void> {
  const startedAt = Date.now();
  logAgentInfo("job.start", { jobId, type: "refresh_path", pathId });

  try {
    await updateJob(jobId, {
      status: "running",
      stage: "Preparing path refresh with latest skills...",
      progress: 10,
    });

    const store = await readStore();
    const existingPath = store.paths.find((p) => p.id === pathId);
    if (!existingPath) {
      throw new Error("Learning path no longer exists.");
    }
    if (existingPath.status === "completed") {
      throw new Error("Completed learning paths cannot be refreshed.");
    }
    if (store.skills.length === 0) {
      throw new Error(
        "Add at least one skill to your rubric before refreshing a learning path."
      );
    }

    const completedModules = existingPath.steps
      .filter((s) => s.done)
      .sort((a, b) => a.order - b.order)
      .map((s) => ({
        title: s.title,
        targetSkill: s.targetSkill,
        targetLevel: s.targetLevel,
      }));
    const completedSubStepTitles = existingPath.steps.flatMap((s) =>
      (s.subSteps ?? [])
        .filter((sub) => sub.done)
        .map((sub) => `${s.targetSkill}: ${sub.title}`)
    );

    const existingJob = await getJobById(jobId);
    const savedCheckpoint =
      existingJob?.checkpoint?.kind === "learning_path"
        ? existingJob.checkpoint
        : undefined;

    const skillsSnapshotAt = getLatestSkillsTimestamp(store.skills);
    const taxonomy = getTaxonomySkills();
    const generated = await generateLearningPathAgent(
      {
        goalTitle: existingPath.goalTitle,
        goalDescription: existingPath.goalDescription,
        goalType: existingPath.goalType,
        currentSkills: store.skills,
        taxonomy,
        checkpoint: savedCheckpoint,
        onCheckpoint: async (checkpoint) => {
          await updateJob(jobId, { checkpoint });
        },
        ...(completedModules.length > 0 || completedSubStepTitles.length > 0
          ? {
              existingProgress: {
                completedModules,
                completedSubStepTitles,
              },
            }
          : {}),
      },
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      }
    );

    const mergedSteps = mergeRefreshedSteps(existingPath.steps, generated.steps);
    const updatedPath = await refreshLearningPathContent(pathId, {
      estimatedTimeline: generated.estimatedTimeline,
      gaps: generated.gaps,
      steps: mergedSteps,
      skillsSnapshotAt,
    });

    if (!updatedPath) {
      throw new Error("Learning path could not be updated.");
    }

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      checkpoint: undefined,
      resultPathId: updatedPath.id,
      resultSummary: `Refreshed "${updatedPath.goalTitle}" with your latest skills (${updatedPath.steps.length} modules)`,
    });

    logAgentInfo("job.complete", {
      jobId,
      type: "refresh_path",
      pathId: updatedPath.id,
      stepsCount: updatedPath.steps.length,
      preservedCompletedModules: completedModules.length,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    logAgentError("job.failed", error, {
      jobId,
      type: "refresh_path",
      pathId,
      durationMs: Date.now() - startedAt,
    });
    await updateJob(jobId, {
      status: "failed",
      stage: "Path refresh failed",
      error: formatAgentError(error),
    });
  }
}

export async function enqueueTextExtractionJob(
  text: string,
  schedule: BackgroundScheduler = defaultScheduler
): Promise<AgentJob> {
  const job = await createJob({
    type: "extract_text",
    status: "queued",
    stage: "Queued for text extraction...",
    progress: 5,
    label: "Extract skills from text",
    retryPayload: { text },
  });
  schedule(() => runTextExtractionJob(job.id, text));
  return job;
}

export async function enqueueResumeExtractionJob(
  file: ResumeFileInput,
  schedule: BackgroundScheduler = defaultScheduler
): Promise<AgentJob> {
  const job = await createJob({
    type: "extract_resume",
    status: "queued",
    stage: `Queued ${file.name} for extraction...`,
    progress: 5,
    label: `Parse resume: ${file.name}`,
    retryPayload: { file },
  });
  schedule(() => runResumeExtractionJob(job.id, file));
  return job;
}

export async function enqueueLearningPathJob(
  goalInput: {
    goalTitle: string;
    goalDescription: string;
    goalType: GoalType;
    targetTimeline?: string;
  },
  schedule: BackgroundScheduler = defaultScheduler
): Promise<AgentJob> {
  const job = await createJob({
    type: "generate_path",
    status: "queued",
    stage: `Queued path generation for "${goalInput.goalTitle}"...`,
    progress: 5,
    label: `Build path: ${goalInput.goalTitle}`,
    retryPayload: { goalInput },
  });
  schedule(() => runLearningPathJob(job.id, goalInput));
  return job;
}

export async function enqueueRefreshLearningPathJob(
  pathId: string,
  goalTitle: string,
  schedule: BackgroundScheduler = defaultScheduler
): Promise<AgentJob> {
  const job = await createJob({
    type: "refresh_path",
    status: "queued",
    stage: `Queued refresh for "${goalTitle}"...`,
    progress: 5,
    label: `Refresh path: ${goalTitle}`,
    retryPayload: { pathId },
  });
  schedule(() => runRefreshLearningPathJob(job.id, pathId));
  return job;
}

export async function retryAgentJob(
  jobId: string,
  schedule: BackgroundScheduler = defaultScheduler
): Promise<AgentJob | null> {
  const job = await getJobById(jobId);
  if (!job) return null;

  const updated = await updateJob(jobId, {
    status: "queued",
    stage: job.checkpoint
      ? "Re-queued (resuming from saved checkpoint)..."
      : "Re-queued...",
    progress: 5,
    error: undefined,
  });
  if (!updated) return null;

  logAgentInfo("job.retry", {
    jobId: updated.id,
    type: updated.type,
    hasCheckpoint: Boolean(updated.checkpoint),
  });

  const payload = updated.retryPayload ?? {};
  if (updated.type === "extract_text" && typeof payload.text === "string") {
    schedule(() => runTextExtractionJob(updated.id, payload.text as string));
  } else if (updated.type === "extract_resume" && payload.file) {
    schedule(() =>
      runResumeExtractionJob(updated.id, payload.file as ResumeFileInput)
    );
  } else if (updated.type === "generate_path" && payload.goalInput) {
    schedule(() =>
      runLearningPathJob(
        updated.id,
        payload.goalInput as {
          goalTitle: string;
          goalDescription: string;
          goalType: GoalType;
          targetTimeline?: string;
        }
      )
    );
  } else if (
    updated.type === "refresh_path" &&
    typeof payload.pathId === "string"
  ) {
    schedule(() =>
      runRefreshLearningPathJob(updated.id, payload.pathId as string)
    );
  }

  return updated;
}
