import { Output, generateText } from "ai";
import { z } from "zod";

import {
  AGENT_MAX_RETRIES,
  AGENT_TIMEOUTS,
  getGeminiModel,
} from "@/lib/agents/config";
import {
  type AgentProgressCallback,
  type ExtractedSkillCandidate,
  type ResumeFileInput,
} from "@/lib/agents/types";
import {
  type TaxonomySkill,
  formatTaxonomyForPrompt,
  resolveCanonicalSkillName,
  resolveEnrichedParentName,
} from "@/lib/taxonomy";
import {
  DEFAULT_SKILL_LEVEL,
  type SkillEntry,
  type SkillLevel,
  type SkillSource,
  normalizeSkillLevel,
} from "@/lib/types";

const extractedSkillItemSchema = z.object({
  name: z
    .string()
    .describe(
      "Canonical real-world skill name. Use exact taxonomy spelling when equivalent (e.g. 'React.js' for React/ReactJS, 'PostgreSQL' for Postgres)."
    ),
  level: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe(
      "Contextual proficiency level 1-5 from explicit experience signals, or null when unsure."
    ),
  levelConfidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence in the assigned proficiency level."),
  relatedTaxonomyParent: z
    .string()
    .nullable()
    .describe(
      "For skills NOT in the taxonomy list, the closest related skill name from the taxonomy list if clearly related (e.g. 'Python' for PyTorch); otherwise null."
    ),
  evidence: z
    .string()
    .describe(
      "Short factual reference to where the skill appears in the source text and any duration/project context."
    ),
});

const extractionResultSchema = z.object({
  skills: z.array(extractedSkillItemSchema),
});

export type RawExtractedSkillItem = z.infer<typeof extractedSkillItemSchema>;

const CONFIDENCE_RANK: Record<RawExtractedSkillItem["levelConfidence"], number> =
  {
    low: 0,
    medium: 1,
    high: 2,
  };

function formatNotes(evidence: string): string {
  const cleaned = evidence.trim().replace(/\s+/g, " ");
  if (cleaned.length <= 220) return cleaned;
  return `${cleaned.slice(0, 217)}...`;
}

/**
 * Deterministic post-processing guardrails for extracted skills:
 * - Drops entries without a non-empty name or source evidence.
 * - Normalizes names via skills.json aliases.
 * - Falls back to DEFAULT_SKILL_LEVEL (3) whenever level is null or confidence is low.
 * - Resolves enrichment parentName against skills.json for out-of-taxonomy skills.
 * - Deduplicates within the batch.
 */
export function postProcessExtractedSkills(
  rawItems: RawExtractedSkillItem[],
  source: SkillSource
): ExtractedSkillCandidate[] {
  const deduped = new Map<
    string,
    {
      candidate: ExtractedSkillCandidate;
      confidenceRank: number;
    }
  >();

  for (const item of rawItems) {
    const rawName = item.name.trim();
    const rawEvidence = item.evidence.trim();
    if (!rawName || !rawEvidence) continue;

    const { canonicalName, taxonomyMatch } = resolveCanonicalSkillName(rawName);
    if (!canonicalName) continue;

    const isFallbackLevel =
      item.level === null || item.levelConfidence === "low";
    const resolvedLevel: SkillLevel = isFallbackLevel
      ? DEFAULT_SKILL_LEVEL
      : normalizeSkillLevel(item.level);

    const resolvedParent = taxonomyMatch
      ? taxonomyMatch.parentName
      : resolveEnrichedParentName(item.relatedTaxonomyParent);
    const safeParent =
      resolvedParent &&
      resolvedParent.toLowerCase() !== canonicalName.toLowerCase()
        ? resolvedParent
        : null;

    const candidate: ExtractedSkillCandidate = {
      name: canonicalName,
      level: resolvedLevel,
      source,
      notes: formatNotes(rawEvidence),
      parentName: safeParent,
      isFallbackLevel,
    };

    const key = canonicalName.toLowerCase();
    const incomingRank = CONFIDENCE_RANK[item.levelConfidence];
    const existing = deduped.get(key);

    if (!existing) {
      deduped.set(key, { candidate, confidenceRank: incomingRank });
      continue;
    }

    const existingIsFallback = Boolean(existing.candidate.isFallbackLevel);
    const shouldReplace =
      incomingRank > existing.confidenceRank ||
      (incomingRank === existing.confidenceRank &&
        !isFallbackLevel &&
        existingIsFallback) ||
      (incomingRank === existing.confidenceRank &&
        isFallbackLevel === existingIsFallback &&
        candidate.level > existing.candidate.level) ||
      (incomingRank === existing.confidenceRank &&
        isFallbackLevel === existingIsFallback &&
        candidate.level === existing.candidate.level &&
        (candidate.notes?.length ?? 0) >
          (existing.candidate.notes?.length ?? 0));

    if (shouldReplace) {
      deduped.set(key, { candidate, confidenceRank: incomingRank });
    }
  }

  return Array.from(deduped.values()).map((entry) => entry.candidate);
}

function buildExtractionSystemPrompt(): string {
  const taxonomyList = formatTaxonomyForPrompt();

  return [
    "You are a precise skill extraction agent for an upskilling platform.",
    "Analyze the provided resume Markdown or free-form text and extract ONLY real-world skills explicitly evidenced in the source.",
    "",
    "STRICT RULES:",
    "1. Grounding (NEVER invent skills): Extract only real-world technical skills (languages, frameworks, cloud/DevOps, databases, AI/data, testing, tools, architecture) and professional non-technical skills (e.g., Agile, Scrum, Project Management, Technical Leadership, Stakeholder Management, Mentoring, Product Strategy, UX Research) that are explicitly mentioned in the text.",
    "   - NEVER infer unmentioned parent or sibling skills (e.g., do NOT add JavaScript just because React is mentioned unless JavaScript is written; do NOT add SQL just because PostgreSQL is mentioned unless SQL is written).",
    "   - NEVER extract non-skills such as company names, cities, university degrees, job titles alone, or generic adjectives ('hard-working', 'fast learner').",
    "   - If no real-world skills appear in the text, return { skills: [] }.",
    "2. Open-world + Taxonomy Enrichment: The taxonomy below is a canonical naming reference, NOT a closed list. Extract real-world skills even when they are outside the taxonomy.",
    "   - For skills NOT in the taxonomy, set relatedTaxonomyParent to the single closest related skill name from the taxonomy list if clearly related (e.g., 'PyTorch' -> 'Python' or 'Machine Learning', 'Helm' -> 'Kubernetes', 'Redux' -> 'React.js'); otherwise null.",
    "3. Normalization: Merge aliases/variants within the source into one skill. Whenever an equivalent skill exists in the taxonomy, ALWAYS output the exact taxonomy name (e.g., 'React' / 'ReactJS' / 'React 18' -> 'React.js', 'Postgres' -> 'PostgreSQL', 'Node' / 'NodeJS' -> 'Node.js', 'K8s' -> 'Kubernetes', 'Go' -> 'Golang', 'RESTful APIs' -> 'REST API'). Strip version numbers.",
    "4. Contextual Proficiency Level (1-5) with safe default:",
    "   - 1 (Novice): coursework only, introductory exposure, currently learning, < 6 months.",
    "   - 2 (Beginner): basic familiarity, 1 small project/internship, 6-18 months, 'familiar with' / 'basic'.",
    "   - 3 (Intermediate - DEFAULT): ~1.5-3 years production use, listed in a skills section without duration/depth context, or ANY doubt.",
    "   - 4 (Advanced): 3-5+ years, multiple production roles/projects, optimization/ownership, 'proficient' / 'strong' / 'senior'.",
    "   - 5 (Expert): 5-7+ years or Staff/Principal/Architect ownership, system design leadership, mentoring teams.",
    "   - Set levelConfidence to 'low' and level to null whenever context is ambiguous.",
    "",
    `Canonical Taxonomy Reference (skills.json):\n${taxonomyList}`,
  ].join("\n");
}

async function runSkillExtraction(
  content: string,
  source: SkillSource,
  existingSkills: SkillEntry[],
  onProgress: AgentProgressCallback,
  sourceDescription: string
): Promise<ExtractedSkillCandidate[]> {
  const trimmed = content.trim();
  if (!trimmed) {
    return [];
  }

  const model = getGeminiModel();

  await onProgress("Connecting to Gemini skill extraction agent...", 30);

  const existingNames = existingSkills.map((s) => s.name);
  const userPrompt = [
    `Source type: ${sourceDescription}`,
    existingNames.length > 0
      ? `Existing user rubric skills (for consistent canonical naming; backend handles additive deduplication): ${existingNames.join(", ")}`
      : "Existing user rubric skills: (empty)",
    "",
    "--- BEGIN SOURCE CONTENT ---",
    trimmed,
    "--- END SOURCE CONTENT ---",
  ].join("\n");

  await onProgress("Extracting & contextualizing skills...", 55);

  const result = await generateText({
    model,
    maxRetries: AGENT_MAX_RETRIES,
    abortSignal: AbortSignal.timeout(AGENT_TIMEOUTS.extractionMs),
    providerOptions: {
      google: {
        structuredOutputs: true,
      },
    },
    output: Output.object({
      schema: extractionResultSchema,
    }),
    system: buildExtractionSystemPrompt(),
    prompt: userPrompt,
  });

  await onProgress("Normalizing taxonomy & validating proficiency levels...", 85);

  return postProcessExtractedSkills(result.output.skills, source);
}

/**
 * Extracts normalized, contextualized skills from free-form text or pasted resume content.
 */
export async function extractSkillsFromTextAgent(
  text: string,
  _taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback,
  existingSkills: SkillEntry[] = []
): Promise<ExtractedSkillCandidate[]> {
  return runSkillExtraction(
    text,
    "text",
    existingSkills,
    onProgress,
    "Pasted resume or skill description text"
  );
}

/**
 * Extracts normalized, contextualized skills from Markdown produced by @firecrawl/anydoc.
 */
export async function extractSkillsFromResumeAgent(
  file: ResumeFileInput,
  _taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback,
  existingSkills: SkillEntry[] = []
): Promise<ExtractedSkillCandidate[]> {
  await onProgress(`Sending ${file.name} Markdown to Gemini agent...`, 20);
  return runSkillExtraction(
    file.textContent,
    "resume",
    existingSkills,
    onProgress,
    `Uploaded resume "${file.name}" converted to Markdown`
  );
}
