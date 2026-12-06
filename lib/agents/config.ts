import { createGoogleGenerativeAI } from "@ai-sdk/google";

import { AgentConfigurationError } from "@/lib/agents/errors";

export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
export const AGENT_MAX_RETRIES = 2;

export const AGENT_TIMEOUTS = {
  extractionMs: 60_000,
  gapAnalysisMs: 60_000,
  webResearchMs: 60_000,
  pathPlanMs: 90_000,
} as const;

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

export function getGeminiProvider() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new AgentConfigurationError(
      "Gemini API key is not configured. Add GOOGLE_GENERATIVE_AI_API_KEY to .env.local and restart the server (see README.md)."
    );
  }

  return createGoogleGenerativeAI({ apiKey });
}

export function getGeminiModel() {
  return getGeminiProvider()(getGeminiModelId());
}
