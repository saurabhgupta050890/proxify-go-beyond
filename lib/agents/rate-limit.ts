import { APICallError, RetryError } from "ai";

import {
  getMinRequestIntervalMs,
  getRateLimitMaxRetries,
} from "@/lib/agents/config";
import { AgentConfigurationError } from "@/lib/agents/errors";
import { logAgentInfo, logAgentWarn } from "@/lib/agents/logger";

const MAX_RETRY_AFTER_MS = 180_000;
const RETRY_BUFFER_MS = 1_500;
const TRANSIENT_CAUSE_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

interface GeminiPacerState {
  tail: Promise<void>;
  lastRequestEndAt: number;
  cooldownUntil: number;
}

const globalForPacer = globalThis as typeof globalThis & {
  __goBeyondGeminiPacer?: GeminiPacerState;
};

function getPacerState(): GeminiPacerState {
  if (!globalForPacer.__goBeyondGeminiPacer) {
    globalForPacer.__goBeyondGeminiPacer = {
      tail: Promise.resolve(),
      lastRequestEndAt: 0,
      cooldownUntil: 0,
    };
  }
  return globalForPacer.__goBeyondGeminiPacer;
}

export function resetGeminiPacerForTests(): void {
  globalForPacer.__goBeyondGeminiPacer = {
    tail: Promise.resolve(),
    lastRequestEndAt: 0,
    cooldownUntil: 0,
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unwrapRootError(error: unknown): unknown {
  return RetryError.isInstance(error) ? (error.lastError ?? error) : error;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  key: string
): string | undefined {
  if (!headers) return undefined;
  const target = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return undefined;
}

/**
 * Extracts a server-requested retry delay (in ms + 1.5s buffer, capped at 180s)
 * from Retry-After / x-ratelimit-reset-after headers or Gemini error bodies/messages.
 */
export function parseRetryAfterMs(error: unknown): number | null {
  const root = unwrapRootError(error);
  let detectedMs: number | null = null;

  if (APICallError.isInstance(root)) {
    const headerVal =
      getHeaderCaseInsensitive(root.responseHeaders, "retry-after") ??
      getHeaderCaseInsensitive(root.responseHeaders, "x-ratelimit-reset-after");

    if (headerVal) {
      const trimmed = headerVal.trim();
      const numericSeconds = Number(trimmed);
      if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
        detectedMs = numericSeconds * 1_000;
      } else {
        const parsedDate = Date.parse(trimmed);
        if (!Number.isNaN(parsedDate)) {
          detectedMs = Math.max(0, parsedDate - Date.now());
        }
      }
    }

    if (detectedMs === null && root.responseBody) {
      detectedMs = parseRetryTextHints(root.responseBody);
    }
  }

  if (detectedMs === null && root instanceof Error && root.message) {
    detectedMs = parseRetryTextHints(root.message);
  }

  if (detectedMs === null || !Number.isFinite(detectedMs)) {
    return null;
  }

  return Math.min(MAX_RETRY_AFTER_MS, Math.ceil(detectedMs) + RETRY_BUFFER_MS);
}

function parseRetryTextHints(text: string): number | null {
  const retryDelayMatch = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(text);
  if (retryDelayMatch) {
    return Number(retryDelayMatch[1]) * 1_000;
  }

  const retryInMatch =
    /retry\s+in\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i.exec(text);
  if (retryInMatch) {
    return Number(retryInMatch[1]) * 1_000;
  }

  return null;
}

export function isRateLimitError(error: unknown): boolean {
  const root = unwrapRootError(error);
  if (APICallError.isInstance(root)) {
    if (root.statusCode === 429) return true;
    if (
      root.responseBody &&
      /RESOURCE_EXHAUSTED|rate[- ]?limit|quota exceeded/i.test(
        root.responseBody
      )
    ) {
      return true;
    }
  }

  if (root instanceof Error) {
    return /RESOURCE_EXHAUSTED|rate[- ]?limit|quota exceeded/i.test(
      root.message
    );
  }

  return false;
}

export function isTransientAgentError(error: unknown): boolean {
  const root = unwrapRootError(error);
  if (root instanceof AgentConfigurationError) return false;

  if (APICallError.isInstance(root)) {
    const status = root.statusCode;
    if (status === 400 || status === 401 || status === 403 || status === 404) {
      return false;
    }
    if (
      status === 408 ||
      status === 429 ||
      status === 500 ||
      status === 502 ||
      status === 503 ||
      status === 504
    ) {
      return true;
    }
    if (root.isRetryable) {
      return true;
    }
  }

  if (root && typeof root === "object" && "cause" in root) {
    const cause = (root as { cause?: unknown }).cause;
    if (cause && typeof cause === "object" && "code" in cause) {
      const code = (cause as { code?: unknown }).code;
      if (typeof code === "string" && TRANSIENT_CAUSE_CODES.has(code)) {
        return true;
      }
    }
  }

  return false;
}

export function computeRetryDelayMs(
  error: unknown,
  attempt: number,
  jitterMs: number = Math.floor(Math.random() * 1_000)
): number {
  const serverDelay = parseRetryAfterMs(error);
  const exponent = Math.max(0, attempt - 1);
  const base = isRateLimitError(error)
    ? Math.min(120_000, 15_000 * 2 ** exponent)
    : Math.min(45_000, 5_000 * 2 ** exponent);

  return Math.max(serverDelay ?? 0, base) + Math.max(0, jitterMs);
}

export function setGlobalGeminiCooldown(waitMs: number): void {
  const pacer = getPacerState();
  pacer.cooldownUntil = Math.max(pacer.cooldownUntil, Date.now() + waitMs);
}

/**
 * Serializes outbound Gemini calls across concurrent jobs/stages and enforces
 * minimum spacing + global 429 cooldown windows to prevent back-to-back bursts.
 */
export async function runPacedGeminiSlot<T>(
  fn: () => Promise<T>,
  onPacingWait?: (waitMs: number) => Promise<void> | void
): Promise<T> {
  const pacer = getPacerState();

  const runSlot = async (): Promise<T> => {
    const minIntervalMs = getMinRequestIntervalMs();
    const earliestAt = Math.max(
      pacer.lastRequestEndAt > 0 ? pacer.lastRequestEndAt + minIntervalMs : 0,
      pacer.cooldownUntil
    );
    const waitMs = Math.max(0, earliestAt - Date.now());

    if (waitMs > 0) {
      logAgentInfo("llm.pacer.wait", { waitMs });
      await onPacingWait?.(waitMs);
      await sleep(waitMs);
    }

    try {
      return await fn();
    } finally {
      pacer.lastRequestEndAt = Date.now();
    }
  };

  const next = pacer.tail.then(runSlot, runSlot);
  pacer.tail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export interface RateLimitWaitInfo {
  kind: "pacing" | "rate_limit" | "transient";
  waitMs: number;
  attempt: number;
  maxRetries: number;
}

/**
 * Executes a single Gemini call under global request pacing and rate-limit-aware
 * backoff retries within the hard deadline budget.
 */
export async function executeWithRateLimit<T>(options: {
  label: string;
  hardTimeoutMs: number;
  maxRetries?: number;
  onWait?: (info: RateLimitWaitInfo) => Promise<void> | void;
  run: (remainingTimeoutMs: number) => Promise<T>;
}): Promise<T> {
  const maxRetries = options.maxRetries ?? getRateLimitMaxRetries();
  const deadlineAt = Date.now() + options.hardTimeoutMs;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await runPacedGeminiSlot(
        () => {
          const remainingMs = Math.max(5_000, deadlineAt - Date.now());
          return options.run(remainingMs);
        },
        async (waitMs) => {
          await options.onWait?.({
            kind: "pacing",
            waitMs,
            attempt,
            maxRetries,
          });
        }
      );
    } catch (error) {
      const rateLimited = isRateLimitError(error);
      const retryable = rateLimited || isTransientAgentError(error);
      if (
        error instanceof AgentConfigurationError ||
        !retryable ||
        attempt >= maxRetries
      ) {
        throw error;
      }

      const waitMs = computeRetryDelayMs(error, attempt + 1);
      if (Date.now() + waitMs >= deadlineAt) {
        throw error;
      }

      const kind = rateLimited ? "rate_limit" : "transient";
      if (rateLimited) {
        setGlobalGeminiCooldown(waitMs);
      }

      logAgentWarn("llm.retry.wait", {
        label: options.label,
        kind,
        attempt: attempt + 1,
        maxRetries,
        waitMs,
      });

      await options.onWait?.({
        kind,
        waitMs,
        attempt: attempt + 1,
        maxRetries,
      });
      await sleep(waitMs);
    }
  }

  throw new Error(`Exhausted retries for ${options.label}`);
}
