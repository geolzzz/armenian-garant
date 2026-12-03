import "server-only";

import Anthropic from "@anthropic-ai/sdk";

// The model is reached only from the server. The key comes from AI_API_KEY and is never sent
// to the browser; the model from AI_MODEL. The base URL is set explicitly (AI_BASE_URL or the
// public API) so that an ANTHROPIC_BASE_URL left in the environment by other tools is not used.

export const DEFAULT_MODEL = "claude-opus-5-5";

const g = globalThis as { __aiClient?: Anthropic };

export function aiConfigured(): boolean {
  return Boolean(process.env.AI_API_KEY);
}

export function aiClient(): Anthropic {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) throw new Error("AI_API_KEY is not set");
  g.__aiClient ??= new Anthropic({
    apiKey,
    authToken: null,
    baseURL: process.env.AI_BASE_URL || "https://api.anthropic.com",
    timeout: 120_000,
    maxRetries: 2,
  });
  return g.__aiClient;
}

export function aiModel(): string {
  return process.env.AI_MODEL || DEFAULT_MODEL;
}

/** Models that accept the server-side refusal fallback ("default" routing by category). */
const FALLBACK_MODELS = new Set([
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-fable-5-1",
  "claude-fable-5-2",
  "claude-sonnet-5-5",
]);

export function fallbackParams(model: string) {
  return FALLBACK_MODELS.has(model)
    ? {
        betas: ["server-side-fallback-2026-07-01" as const],
        fallbacks: "default" as const,
      }
    : {};
}
