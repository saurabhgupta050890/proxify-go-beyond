import {
  type ResumeFileInput,
  extractSkillsFromResumeAgent,
  extractSkillsFromTextAgent,
  generateLearningPathAgent,
} from "@/lib/agents/placeholders";
import {
  createJob,
  createLearningPath,
  getJobById,
  readStore,
  updateJob,
  upsertSkills,
} from "@/lib/store";
import { getTaxonomySkills } from "@/lib/taxonomy";
import { type AgentJob, type GoalType } from "@/lib/types";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Unexpected agent execution error";
}

async function runTextExtractionJob(jobId: string, text: string): Promise<void> {
  try {
    await updateJob(jobId, {
      status: "running",
      stage: "Starting skill extraction agent...",
      progress: 10,
    });

    const taxonomy = getTaxonomySkills();
    const candidates = await extractSkillsFromTextAgent(
      text,
      taxonomy,
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      }
    );

    const { added, allAffectedIds } = await upsertSkills(candidates);

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      extractedSkillIds: allAffectedIds,
      resultSummary:
        added.length > 0
          ? `Added ${added.length} skill${added.length === 1 ? "" : "s"} to your rubric`
          : `Matched ${allAffectedIds.length} existing skill${allAffectedIds.length === 1 ? "" : "s"} in your rubric`,
    });
  } catch (error) {
    await updateJob(jobId, {
      status: "failed",
      stage: "Extraction failed",
      error: getErrorMessage(error),
    });
  }
}

async function runResumeExtractionJob(
  jobId: string,
  file: ResumeFileInput
): Promise<void> {
  try {
    await updateJob(jobId, {
      status: "running",
      stage: `Preparing ${file.name}...`,
      progress: 10,
    });

    const taxonomy = getTaxonomySkills();
    const candidates = await extractSkillsFromResumeAgent(
      file,
      taxonomy,
      async (stage, progress) => {
        await updateJob(jobId, { stage, progress });
      }
    );

    const { added, allAffectedIds } = await upsertSkills(candidates);

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      extractedSkillIds: allAffectedIds,
      resultSummary:
        added.length > 0
          ? `Extracted ${added.length} new skill${added.length === 1 ? "" : "s"} from ${file.name}`
          : `Verified ${allAffectedIds.length} skill${allAffectedIds.length === 1 ? "" : "s"} from ${file.name}`,
    });
  } catch (error) {
    await updateJob(jobId, {
      status: "failed",
      stage: "Resume extraction failed",
      error: getErrorMessage(error),
    });
  }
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
  try {
    await updateJob(jobId, {
      status: "running",
      stage: "Initializing gap analysis agent...",
      progress: 10,
    });

    const store = await readStore();
    if (store.skills.length === 0) {
      throw new Error("Add at least one skill to your rubric before creating a learning path.");
    }

    const taxonomy = getTaxonomySkills();
    const generated = await generateLearningPathAgent(
      {
        ...goalInput,
        currentSkills: store.skills,
        taxonomy,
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
    });

    await updateJob(jobId, {
      status: "completed",
      stage: "Completed",
      progress: 100,
      resultPathId: createdPath.id,
      resultSummary: `Built ${createdPath.steps.length}-step path for "${createdPath.goalTitle}"`,
    });
  } catch (error) {
    await updateJob(jobId, {
      status: "failed",
      stage: "Learning path generation failed",
      error: getErrorMessage(error),
    });
  }
}

export async function enqueueTextExtractionJob(text: string): Promise<AgentJob> {
  const job = await createJob({
    type: "extract_text",
    status: "queued",
    stage: "Queued for text extraction...",
    progress: 5,
    label: "Extract skills from text",
    retryPayload: { text },
  });
  void runTextExtractionJob(job.id, text);
  return job;
}

export async function enqueueResumeExtractionJob(
  file: ResumeFileInput
): Promise<AgentJob> {
  const job = await createJob({
    type: "extract_resume",
    status: "queued",
    stage: `Queued ${file.name} for extraction...`,
    progress: 5,
    label: `Parse resume: ${file.name}`,
    retryPayload: { file },
  });
  void runResumeExtractionJob(job.id, file);
  return job;
}

export async function enqueueLearningPathJob(goalInput: {
  goalTitle: string;
  goalDescription: string;
  goalType: GoalType;
  targetTimeline?: string;
}): Promise<AgentJob> {
  const job = await createJob({
    type: "generate_path",
    status: "queued",
    stage: `Queued path generation for "${goalInput.goalTitle}"...`,
    progress: 5,
    label: `Build path: ${goalInput.goalTitle}`,
    retryPayload: { goalInput },
  });
  void runLearningPathJob(job.id, goalInput);
  return job;
}

export async function retryAgentJob(jobId: string): Promise<AgentJob | null> {
  const job = await getJobById(jobId);
  if (!job) return null;

  const updated = await updateJob(jobId, {
    status: "queued",
    stage: "Re-queued...",
    progress: 5,
    error: undefined,
  });
  if (!updated) return null;

  const payload = updated.retryPayload ?? {};
  if (updated.type === "extract_text" && typeof payload.text === "string") {
    void runTextExtractionJob(updated.id, payload.text);
  } else if (updated.type === "extract_resume" && payload.file) {
    void runResumeExtractionJob(updated.id, payload.file as ResumeFileInput);
  } else if (updated.type === "generate_path" && payload.goalInput) {
    void runLearningPathJob(
      updated.id,
      payload.goalInput as {
        goalTitle: string;
        goalDescription: string;
        goalType: GoalType;
        targetTimeline?: string;
      }
    );
  }

  return updated;
}
