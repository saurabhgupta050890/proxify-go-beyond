import { type TaxonomySkill } from "@/lib/taxonomy";
import {
  type GoalType,
  type LearningPathJobCheckpoint,
  type LearningStep,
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
  parentName?: string | null;
  isFallbackLevel?: boolean;
}

export interface ResumeFileInput {
  name: string;
  mimeType: string;
  size: number;
  textContent: string;
}

export interface ExistingPathProgress {
  completedModules: Array<{
    title: string;
    targetSkill: string;
    targetLevel: SkillLevel;
  }>;
  completedSubStepTitles: string[];
}

export interface GenerateLearningPathInput {
  goalTitle: string;
  goalDescription: string;
  goalType: GoalType;
  targetTimeline?: string;
  currentSkills: SkillEntry[];
  taxonomy: TaxonomySkill[];
  existingProgress?: ExistingPathProgress;
  checkpoint?: LearningPathJobCheckpoint;
  onCheckpoint?: (checkpoint: LearningPathJobCheckpoint) => Promise<void> | void;
}

export interface GeneratedLearningPathOutput {
  estimatedTimeline: string;
  gaps: SkillGapItem[];
  steps: LearningStep[];
}
