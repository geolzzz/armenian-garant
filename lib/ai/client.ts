import "server-only";

import Anthropic from "@anthropic-ai/sdk";

// The model is reached only from the server. The key comes from AI_API_KEY and is never sent
// to the browser; the model from AI_MODEL. Two kinds of API are supported (AI_PROVIDER):
//   anthropic          the Claude API (default);
//   openai-compatible  any /chat/completions API: NVIDIA NIM, DeepSeek, a local vLLM, …
// The base URL is set explicitly (AI_BASE_URL or the provider's public API) so that a base URL
// left in the environment by other tools is never used.

export type Provider = "anthropic" | "openai-compatible";

export const DEFAULT_MODEL: Record<Provider, string> = {
  anthropic: "claude-opus-5-5",
  "openai-compatible": "nvidia/nemotron-3.5-super-vl-120b-a12b",
};

const DEFAULT_BASE_URL: Record<Provider, string> = {
  anthropic: "https://api.anthropic.com",
  "openai-compatible": "https://integrate.api.nvidia.com/v1",
};

export function aiProvider(): Provider {
  const p = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  return p === "openai-compatible" || p === "openai" || p === "nvidia"
    ? "openai-compatible"
    : "anthropic";
}

export function aiConfigured(): boolean {
  return Boolean(process.env.AI_API_KEY);
}

export function aiApiKey(): string {
  const key = process.env.AI_API_KEY;
  if (!key) throw new Error("AI_API_KEY is not set");
  return key;
}

export function aiBaseUrl(): string {
  return (process.env.AI_BASE_URL || DEFAULT_BASE_URL[aiProvider()]).replace(
    /\/+$/,
    "",
  );
}

export function aiModel(): string {
  return process.env.AI_MODEL || DEFAULT_MODEL[aiProvider()];
}

/** Extra fields for every OpenAI-compatible request, from AI_EXTRA_BODY (a JSON object). */
export function aiExtraBody(): Record<string, unknown> {
  const raw = process.env.AI_EXTRA_BODY;
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v))
      return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  console.error("[ai] AI_EXTRA_BODY is not a JSON object, ignored");
  return {};
}

const g = globalThis as { __aiClient?: Anthropic };

export function anthropicClient(): Anthropic {
  g.__aiClient ??= new Anthropic({
    apiKey: aiApiKey(),
    authToken: null,
    baseURL: aiBaseUrl(),
    timeout: 120_000,
    maxRetries: 2,
  });
  return g.__aiClient;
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
