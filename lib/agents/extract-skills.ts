import { Output, generateText } from "ai";
import { z } from "zod";

import {
  AGENT_TIMEOUTS,
  EXTRACTION_CHUNK_OVERLAP_CHARS,
  EXTRACTION_CHUNK_TARGET_CHARS,
  EXTRACTION_CHUNK_THRESHOLD_CHARS,
  getAgentReasoningLevel,
  getGeminiModel,
  getGeminiModelId,
  getStageTimeoutMs,
} from "@/lib/agents/config";
import {
  type TokenUsageSummary,
  extractTokenUsage,
  logAgentComm,
  logAgentError,
  logAgentInfo,
} from "@/lib/agents/logger";
import {
  type RateLimitWaitInfo,
  executeWithRateLimit,
} from "@/lib/agents/rate-limit";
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
  type ExtractionJobCheckpoint,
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
    .nullable()
    .describe(
      "Contextual proficiency level (integer 1-5) from explicit experience signals, or null when unsure."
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
      "Ultra-brief factual reference (<= 12 words, e.g. '4 yrs across 2 backend roles') to where the skill appears."
    ),
});

export const extractionResultSchema = z.object({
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
      : normalizeSkillLevel(
          typeof item.level === "number" && Number.isFinite(item.level)
            ? Math.min(5, Math.max(1, Math.round(item.level)))
            : item.level
        );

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
    "   - Keep `evidence` ultra-brief (<= 12 words, e.g. '4 yrs across 2 backend roles' or 'Listed in core skills section').",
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

/**
 * Splits long multi-page Markdown/text into overlapping chunks along heading or
 * paragraph boundaries while keeping typical resumes (<= thresholdChars) intact.
 */
export function splitContentIntoChunks(
  text: string,
  thresholdChars: number = EXTRACTION_CHUNK_THRESHOLD_CHARS,
  targetChars: number = EXTRACTION_CHUNK_TARGET_CHARS,
  overlapChars: number = EXTRACTION_CHUNK_OVERLAP_CHARS
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= thresholdChars) return [trimmed];

  const safeTarget = Math.max(200, targetChars);
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(safeTarget / 3)));
  const minBreakOffset = Math.floor(safeTarget * 0.5);

  const chunks: string[] = [];
  let start = 0;

  while (start < trimmed.length) {
    if (trimmed.length - start <= safeTarget) {
      const tail = trimmed.slice(start).trim();
      if (tail) chunks.push(tail);
      break;
    }

    const windowSlice = trimmed.slice(start, start + safeTarget);
    let breakAt = windowSlice.lastIndexOf("\n#");
    if (breakAt < minBreakOffset) {
      breakAt = windowSlice.lastIndexOf("\n\n");
    }
    if (breakAt < minBreakOffset) {
      breakAt = windowSlice.lastIndexOf("\n");
    }

    const end = breakAt >= minBreakOffset ? start + breakAt : start + safeTarget;
    const chunk = trimmed.slice(start, end).trim();
    if (chunk) chunks.push(chunk);

    if (end >= trimmed.length) break;
    const nextStart = end - safeOverlap;
    start = nextStart > start ? nextStart : start + 1;
  }

  return chunks;
}

function accumulateTokenUsage(
  usages: Array<TokenUsageSummary | undefined>
): TokenUsageSummary | undefined {
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let hasAny = false;

  for (const usage of usages) {
    if (!usage) continue;
    if (typeof usage.inputTokens === "number") {
      inputTokens += usage.inputTokens;
      hasAny = true;
    }
    if (typeof usage.outputTokens === "number") {
      outputTokens += usage.outputTokens;
      hasAny = true;
    }
    if (typeof usage.totalTokens === "number") {
      totalTokens += usage.totalTokens;
      hasAny = true;
    }
  }

  if (!hasAny) return undefined;
  return { inputTokens, outputTokens, totalTokens };
}

export interface SkillExtractionRunOptions {
  checkpoint?: ExtractionJobCheckpoint;
  onCheckpoint?: (checkpoint: ExtractionJobCheckpoint) => Promise<void> | void;
}

function formatWaitMessage(
  waitInfo: RateLimitWaitInfo,
  chunkLabel: string
): string {
  const secs = Math.max(1, Math.ceil(waitInfo.waitMs / 1_000));
  if (waitInfo.kind === "rate_limit") {
    return `Rate limit reached — waiting ${secs}s before retry ${waitInfo.attempt}/${waitInfo.maxRetries} (${chunkLabel})...`;
  }
  if (waitInfo.kind === "transient") {
    return `Temporary API issue — waiting ${secs}s before retry ${waitInfo.attempt}/${waitInfo.maxRetries} (${chunkLabel})...`;
  }
  return `Pacing API call (${secs}s) for ${chunkLabel}...`;
}

async function runSkillExtraction(
  content: string,
  source: SkillSource,
  existingSkills: SkillEntry[],
  onProgress: AgentProgressCallback,
  sourceDescription: string,
  options?: SkillExtractionRunOptions
): Promise<ExtractedSkillCandidate[]> {
  const trimmed = content.trim();
  if (!trimmed) {
    return [];
  }

  const model = getGeminiModel();
  const modelId = getGeminiModelId();
  const chunks = splitContentIntoChunks(trimmed);
  const hardTimeoutMs = getStageTimeoutMs(AGENT_TIMEOUTS.extractionMs);
  const reasoning = getAgentReasoningLevel();
  const startedAt = Date.now();

  const savedChunks =
    options?.checkpoint?.kind === "extraction" &&
    options.checkpoint.chunksCount === chunks.length
      ? { ...options.checkpoint.completedChunks }
      : {};
  const cachedCount = Object.keys(savedChunks).length;

  logAgentInfo("llm.extract_skills.start", {
    model: modelId,
    source,
    inputChars: trimmed.length,
    chunksCount: chunks.length,
    cachedChunks: cachedCount,
    reasoning,
    timeoutMs: hardTimeoutMs,
    existingSkillsCount: existingSkills.length,
  });

  await onProgress(
    cachedCount > 0
      ? `Resuming extraction (${cachedCount}/${chunks.length} sections cached)...`
      : "Connecting to Gemini skill extraction agent...",
    30
  );

  const existingNames = existingSkills.map((s) => s.name);
  const systemPrompt = buildExtractionSystemPrompt();
  const rawResults: RawExtractedSkillItem[][] = new Array(chunks.length);
  const chunkUsages: Array<TokenUsageSummary | undefined> = new Array(
    chunks.length
  );

  await onProgress(
    chunks.length > 1
      ? `Processing ${chunks.length} resume sections sequentially...`
      : "Extracting & contextualizing skills...",
    35
  );

  try {
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
      const chunkKey = String(chunkIndex);
      const cached = savedChunks[chunkKey];
      const progressPct = Math.min(
        82,
        35 + Math.round(((chunkIndex + 1) / chunks.length) * 47)
      );

      if (Array.isArray(cached)) {
        logAgentInfo("llm.extract_skills.chunk_cached", {
          chunk: chunkIndex + 1,
          chunksCount: chunks.length,
          skillsCount: cached.length,
        });
        rawResults[chunkIndex] = cached;
        await onProgress(
          chunks.length > 1
            ? `Reused cached section ${chunkIndex + 1}/${chunks.length}...`
            : "Reused cached extraction result...",
          progressPct
        );
        continue;
      }

      const chunkText = chunks[chunkIndex];
      const chunkLabel =
        chunks.length > 1
          ? `section ${chunkIndex + 1}/${chunks.length}`
          : "skill extraction";
      const sectionHeader =
        chunks.length > 1
          ? `Section ${chunkIndex + 1} of ${chunks.length} from ${sourceDescription}`
          : `Source type: ${sourceDescription}`;

      const userPrompt = [
        sectionHeader,
        existingNames.length > 0
          ? `Existing user rubric skills (for consistent canonical naming; backend handles additive deduplication): ${existingNames.join(", ")}`
          : "Existing user rubric skills: (empty)",
        "",
        "--- BEGIN SOURCE CONTENT ---",
        chunkText,
        "--- END SOURCE CONTENT ---",
      ].join("\n");

      const chunkStartedAt = Date.now();
      logAgentComm("REQUEST", "llm.extract_skills", {
        model: modelId,
        source,
        chunk: chunkIndex + 1,
        chunksCount: chunks.length,
        reasoning,
        temperature: 0.1,
        timeoutMs: hardTimeoutMs,
        system: systemPrompt,
        prompt: userPrompt,
      });

      const result = await executeWithRateLimit({
        label: `extract_skills[${chunkIndex + 1}/${chunks.length}]`,
        hardTimeoutMs,
        onWait: async (waitInfo) => {
          await onProgress(
            formatWaitMessage(waitInfo, chunkLabel),
            Math.max(35, progressPct - 5)
          );
        },
        run: (remainingMs) =>
          generateText({
            model,
            reasoning,
            temperature: 0.1,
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
              schema: extractionResultSchema,
            }),
            system: systemPrompt,
            prompt: userPrompt,
          }),
      });

      const usage = extractTokenUsage(result.usage);
      logAgentComm("RESPONSE", "llm.extract_skills", {
        model: modelId,
        source,
        chunk: chunkIndex + 1,
        chunksCount: chunks.length,
        durationMs: Date.now() - chunkStartedAt,
        finishReason: result.finishReason,
        warnings: result.warnings,
        usage,
        output: result.output,
      });

      rawResults[chunkIndex] = result.output.skills;
      chunkUsages[chunkIndex] = usage;
      savedChunks[chunkKey] = result.output.skills;

      await options?.onCheckpoint?.({
        kind: "extraction",
        chunksCount: chunks.length,
        completedChunks: { ...savedChunks },
      });

      await onProgress(
        chunks.length > 1
          ? `Extracted section ${chunkIndex + 1}/${chunks.length}...`
          : "Extracting & contextualizing skills...",
        progressPct
      );
    }
  } catch (error) {
    logAgentError("llm.extract_skills.error", error, {
      model: modelId,
      source,
      chunksCount: chunks.length,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }

  await onProgress("Normalizing taxonomy & validating proficiency levels...", 88);

  const allRawItems = rawResults.flat();
  const candidates = postProcessExtractedSkills(allRawItems, source);
  logAgentInfo("llm.extract_skills.complete", {
    model: modelId,
    source,
    chunksCount: chunks.length,
    cachedChunks: cachedCount,
    durationMs: Date.now() - startedAt,
    rawCount: allRawItems.length,
    normalizedCount: candidates.length,
    usage: accumulateTokenUsage(chunkUsages),
  });

  return candidates;
}

/**
 * Extracts normalized, contextualized skills from free-form text or pasted resume content.
 */
export async function extractSkillsFromTextAgent(
  text: string,
  _taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback,
  existingSkills: SkillEntry[] = [],
  options?: SkillExtractionRunOptions
): Promise<ExtractedSkillCandidate[]> {
  return runSkillExtraction(
    text,
    "text",
    existingSkills,
    onProgress,
    "Pasted resume or skill description text",
    options
  );
}

/**
 * Extracts normalized, contextualized skills from Markdown produced by @firecrawl/anydoc.
 */
export async function extractSkillsFromResumeAgent(
  file: ResumeFileInput,
  _taxonomy: TaxonomySkill[],
  onProgress: AgentProgressCallback,
  existingSkills: SkillEntry[] = [],
  options?: SkillExtractionRunOptions
): Promise<ExtractedSkillCandidate[]> {
  await onProgress(`Sending ${file.name} Markdown to Gemini agent...`, 20);
  return runSkillExtraction(
    file.textContent,
    "resume",
    existingSkills,
    onProgress,
    `Uploaded resume "${file.name}" converted to Markdown`,
    options
  );
}
