import {
  APICallError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  RetryError,
} from "ai";

export class AgentConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentConfigurationError";
  }
}

export class DocumentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentParseError";
  }
}

export function redactSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]")
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED_KEY]");
}

/**
 * Converts AI SDK, Gemini API, and document-parsing errors into clean,
 * actionable, secret-free messages suitable for Agent Activity UI & toasts.
 */
export function formatAgentError(error: unknown): string {
  if (
    error instanceof AgentConfigurationError ||
    error instanceof DocumentParseError
  ) {
    return redactSecrets(error.message);
  }

  const rootError = RetryError.isInstance(error)
    ? (error.lastError ?? error)
    : error;

  if (APICallError.isInstance(rootError)) {
    const status = rootError.statusCode;
    if (status === 401 || status === 403) {
      return "Invalid Gemini API key or insufficient permissions. Verify GOOGLE_GENERATIVE_AI_API_KEY in .env.local and restart the server.";
    }
    if (status === 429) {
      return "Gemini API rate limit or quota exceeded. Wait a moment and click Retry in Agent Activity.";
    }
    if (status === 404) {
      return "Configured Gemini model was not found. Check GEMINI_MODEL in .env.local (default: gemini-flash-latest).";
    }
    if (status !== undefined && status >= 500) {
      return "Gemini API is temporarily unavailable. Click Retry in Agent Activity to try again.";
    }
    return redactSecrets(
      `Gemini API request failed${status ? ` (HTTP ${status})` : ""}. Click Retry in Agent Activity to try again.`
    );
  }

  if (
    NoObjectGeneratedError.isInstance(rootError) ||
    NoOutputGeneratedError.isInstance(rootError)
  ) {
    return "The AI model returned an unexpected response format. Click Retry in Agent Activity to try again.";
  }

  if (rootError instanceof Error) {
    if (rootError.name === "TimeoutError" || rootError.name === "AbortError") {
      return "The AI request timed out. Try a shorter input or click Retry.";
    }
    if (rootError.message.trim().length > 0) {
      return redactSecrets(rootError.message);
    }
  }

  return "Unexpected agent execution error. Click Retry in Agent Activity to try again.";
}
