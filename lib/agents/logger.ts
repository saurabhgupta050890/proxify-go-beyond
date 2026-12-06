import { APICallError, NoObjectGeneratedError, RetryError } from "ai";

import { isVerboseAgentLoggingEnabled } from "@/lib/agents/config";
import { formatAgentError, redactSecrets } from "@/lib/agents/errors";

export type AgentLogLevel = "INFO" | "WARN" | "ERROR";

export interface TokenUsageSummary {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

function sanitizeLogValue(value: unknown): unknown {
  if (typeof value === "string") {
    return redactSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item));
  }
  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeLogValue(v);
      }
    }
    return cleaned;
  }
  return value;
}

export function extractTokenUsage(usage: unknown): TokenUsageSummary | undefined {
  if (!usage || typeof usage !== "object") return undefined;
  const record = usage as Record<string, unknown>;
  const summary: TokenUsageSummary = {};

  if (typeof record.inputTokens === "number") {
    summary.inputTokens = record.inputTokens;
  }
  if (typeof record.outputTokens === "number") {
    summary.outputTokens = record.outputTokens;
  }
  if (typeof record.totalTokens === "number") {
    summary.totalTokens = record.totalTokens;
  }

  return Object.keys(summary).length > 0 ? summary : undefined;
}

export function formatAgentLogLine(
  level: AgentLogLevel,
  event: string,
  meta?: Record<string, unknown>,
  timestamp: string = new Date().toISOString()
): string {
  const sanitized = meta
    ? (sanitizeLogValue(meta) as Record<string, unknown>)
    : undefined;
  const hasMeta = sanitized && Object.keys(sanitized).length > 0;
  const suffix = hasMeta ? ` ${JSON.stringify(sanitized)}` : "";
  return `[${timestamp}] [agent] [${level}] ${event}${suffix}`;
}

export function formatAgentCommLog(
  direction: "REQUEST" | "RESPONSE",
  event: string,
  payload: Record<string, unknown>,
  timestamp: string = new Date().toISOString()
): string {
  const sanitized = sanitizeLogValue(payload) as Record<string, unknown>;
  return `[${timestamp}] [agent] [COMM:${direction}] ${event}\n${JSON.stringify(sanitized, null, 2)}`;
}

export function logAgentInfo(
  event: string,
  meta?: Record<string, unknown>
): void {
  console.info(formatAgentLogLine("INFO", event, meta));
}

export function logAgentWarn(
  event: string,
  meta?: Record<string, unknown>
): void {
  console.warn(formatAgentLogLine("WARN", event, meta));
}

export function logAgentComm(
  direction: "REQUEST" | "RESPONSE",
  event: string,
  payload: Record<string, unknown>
): void {
  if (!isVerboseAgentLoggingEnabled()) return;
  console.info(formatAgentCommLog(direction, event, payload));
}

function extractCauseDiagnostics(err: unknown): Record<string, unknown> {
  if (!err || typeof err !== "object" || !("cause" in err)) {
    return {};
  }
  const cause = (err as { cause?: unknown }).cause;
  if (!cause) return {};

  if (cause instanceof Error) {
    const causeWithCode = cause as Error & { code?: unknown };
    return {
      causeName: cause.name,
      ...(typeof causeWithCode.code === "string" ||
      typeof causeWithCode.code === "number"
        ? { causeCode: causeWithCode.code }
        : {}),
      causeMessage: cause.message,
    };
  }

  if (typeof cause === "object") {
    const rec = cause as Record<string, unknown>;
    return {
      ...(typeof rec.name === "string" ? { causeName: rec.name } : {}),
      ...(typeof rec.code === "string" || typeof rec.code === "number"
        ? { causeCode: rec.code }
        : {}),
      ...(typeof rec.message === "string"
        ? { causeMessage: rec.message }
        : {}),
    };
  }

  return { causeMessage: String(cause) };
}

export function logAgentError(
  event: string,
  error: unknown,
  meta?: Record<string, unknown>
): void {
  const rootError = RetryError.isInstance(error)
    ? (error.lastError ?? error)
    : error;

  const diagnosticMeta: Record<string, unknown> = {
    ...meta,
    formattedError: formatAgentError(error),
    ...(rootError instanceof Error
      ? { errorName: rootError.name, rawMessage: rootError.message }
      : { rawMessage: String(rootError) }),
    ...extractCauseDiagnostics(rootError),
  };

  if (APICallError.isInstance(rootError)) {
    diagnosticMeta.statusCode = rootError.statusCode;
    diagnosticMeta.url = rootError.url;
    diagnosticMeta.isRetryable = rootError.isRetryable;
    if (rootError.responseBody) {
      diagnosticMeta.responseBody = rootError.responseBody;
    }
  } else if (NoObjectGeneratedError.isInstance(rootError)) {
    diagnosticMeta.finishReason = rootError.finishReason;
    if (rootError.text) {
      diagnosticMeta.rawText = rootError.text;
    }
  }

  console.error(formatAgentLogLine("ERROR", event, diagnosticMeta));
}
