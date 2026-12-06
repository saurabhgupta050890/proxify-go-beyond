import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { Agent as UndiciAgent } from "undici";

import { AgentConfigurationError } from "@/lib/agents/errors";

export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
export const AGENT_MAX_RETRIES = 2;
export const AGENT_HARD_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes

export const AGENT_TIMEOUTS = {
  extractionMs: AGENT_HARD_TIMEOUT_MS,
  gapAnalysisMs: AGENT_HARD_TIMEOUT_MS,
  webResearchMs: AGENT_HARD_TIMEOUT_MS,
  pathPlanMs: AGENT_HARD_TIMEOUT_MS,
} as const;

export const EXTRACTION_CHUNK_THRESHOLD_CHARS = 12_000;
export const EXTRACTION_CHUNK_TARGET_CHARS = 10_000;
export const EXTRACTION_CHUNK_OVERLAP_CHARS = 400;
export const EXTRACTION_CONCURRENCY = 1;

export const DEFAULT_MIN_REQUEST_INTERVAL_MS = 4_000;
export const DEFAULT_RATE_LIMIT_MAX_RETRIES = 3;

export type ExtractionReasoningLevel =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high";

const VALID_REASONING_LEVELS = new Set<ExtractionReasoningLevel>([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
]);

const dispatcherCache = new Map<number, UndiciAgent>();

function getLongTimeoutDispatcher(timeoutMs: number): UndiciAgent {
  const existing = dispatcherCache.get(timeoutMs);
  if (existing) return existing;

  const agent = new UndiciAgent({
    connectTimeout: 60_000,
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
  });
  dispatcherCache.set(timeoutMs, agent);
  return agent;
}

export function getGeminiApiKey(): string | null {
  const key =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    "";
  return key.length > 0 ? key : null;
}

export function getGeminiModelId(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured && configured.length > 0
    ? configured
    : DEFAULT_GEMINI_MODEL;
}

export function isWebSearchEnabled(): boolean {
  const raw = process.env.GEMINI_ENABLE_WEB_SEARCH?.trim().toLowerCase();
  if (raw === "false" || raw === "0") {
    return false;
  }
  return true;
}

export function isVerboseAgentLoggingEnabled(): boolean {
  const raw = process.env.GEMINI_LOG_VERBOSE?.trim().toLowerCase();
  if (raw === "false" || raw === "0") {
    return false;
  }
  return true;
}

export function getStageTimeoutMs(
  defaultMs: number = AGENT_HARD_TIMEOUT_MS
): number {
  const raw = process.env.GEMINI_TIMEOUT_MS?.trim();
  if (!raw) return defaultMs;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 10_000) {
    return parsed;
  }
  return defaultMs;
}

export function getMinRequestIntervalMs(): number {
  const raw = process.env.GEMINI_MIN_REQUEST_INTERVAL_MS?.trim();
  if (!raw) return DEFAULT_MIN_REQUEST_INTERVAL_MS;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 0) {
    return parsed;
  }
  return DEFAULT_MIN_REQUEST_INTERVAL_MS;
}

export function getRateLimitMaxRetries(): number {
  const raw = process.env.GEMINI_RATE_LIMIT_RETRIES?.trim();
  if (!raw) return DEFAULT_RATE_LIMIT_MAX_RETRIES;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5) {
    return parsed;
  }
  return DEFAULT_RATE_LIMIT_MAX_RETRIES;
}

export function getAgentReasoningLevel(): ExtractionReasoningLevel {
  const raw =
    process.env.GEMINI_REASONING_LEVEL?.trim().toLowerCase() ||
    process.env.GEMINI_EXTRACTION_REASONING?.trim().toLowerCase();
  if (raw && VALID_REASONING_LEVELS.has(raw as ExtractionReasoningLevel)) {
    return raw as ExtractionReasoningLevel;
  }
  return "minimal";
}

export function getExtractionReasoningLevel(): ExtractionReasoningLevel {
  return getAgentReasoningLevel();
}

export function getGeminiProvider() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new AgentConfigurationError(
      "Gemini API key is not configured. Add GOOGLE_GENERATIVE_AI_API_KEY to .env.local and restart the server (see README.md)."
    );
  }

  const hardTimeoutMs = getStageTimeoutMs(AGENT_HARD_TIMEOUT_MS);
  const dispatcher = getLongTimeoutDispatcher(hardTimeoutMs);

  const longTimeoutFetch: typeof fetch = (input, init) => {
    const requestInit = {
      ...(init ?? {}),
      dispatcher,
    } as RequestInit & { dispatcher: UndiciAgent };
    return fetch(input, requestInit);
  };

  return createGoogleGenerativeAI({
    apiKey,
    fetch: longTimeoutFetch,
  });
}

export function getGeminiModel() {
  return getGeminiProvider()(getGeminiModelId());
}
