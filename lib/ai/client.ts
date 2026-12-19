import "server-only";

// Which models answer, and how they are reached. Server only: keys are read from the
// environment and never sent to the browser.
//
// One model (simple setup):
//   AI_PROVIDER  anthropic (default) | openai-compatible
//   AI_API_KEY, AI_MODEL, AI_BASE_URL, AI_EXTRA_BODY (JSON, openai-compatible only)
//
// A chain of models, tried in order until one gives an answer whose citations pass the check:
//   AI_MODELS="nvidia:z-ai/glm-5.3-flash, gemini:gemini-2.5-flash"
// Each entry is endpoint:model. Known endpoints and the variable each reads its key from are in
// ENDPOINTS; "default" is the simple setup above. The base URL is always set explicitly, so a
// base URL left in the environment by other tools is never used.

export type Provider = "anthropic" | "openai-compatible";

export interface Target {
  /** endpoint:model, for logs and the evaluation report. */
  label: string;
  provider: Provider;
  baseUrl: string;
  apiKey: string | undefined;
  model: string;
  extraBody: Record<string, unknown>;
}

interface Endpoint {
  provider: Provider;
  baseUrl: string;
  keyVar: string;
}

const ENDPOINTS: Record<string, Endpoint> = {
  nvidia: {
    provider: "openai-compatible",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    keyVar: "NVIDIA_API_KEY",
  },
  gemini: {
    provider: "openai-compatible",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyVar: "GEMINI_API_KEY",
  },
  deepseek: {
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com",
    keyVar: "DEEPSEEK_API_KEY",
  },
  anthropic: {
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com",
    keyVar: "AI_API_KEY",
  },
};

export const DEFAULT_MODEL: Record<Provider, string> = {
  anthropic: "claude-opus-5-5",
  "openai-compatible": "z-ai/glm-5.3-flash",
};

const DEFAULT_BASE_URL: Record<Provider, string> = {
  anthropic: "https://api.anthropic.com",
  "openai-compatible": "https://integrate.api.nvidia.com/v1",
};

function defaultProvider(): Provider {
  const p = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  return p === "openai-compatible" || p === "openai" || p === "nvidia"
    ? "openai-compatible"
    : "anthropic";
}

function parseExtraBody(raw: string | undefined): Record<string, unknown> {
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

function defaultTarget(model?: string): Target {
  const provider = defaultProvider();
  const m = model || process.env.AI_MODEL || DEFAULT_MODEL[provider];
  return {
    label: `default:${m}`,
    provider,
    baseUrl: (process.env.AI_BASE_URL || DEFAULT_BASE_URL[provider]).replace(
      /\/+$/,
      "",
    ),
    apiKey: process.env.AI_API_KEY,
    model: m,
    extraBody:
      provider === "openai-compatible"
        ? parseExtraBody(process.env.AI_EXTRA_BODY)
        : {},
  };
}

interface ModelEntry {
  endpoint: string;
  model: string;
  extra?: Record<string, unknown>;
}

/**
 * AI_MODELS as a list: "endpoint:model, endpoint:model", or a JSON array of
 * {"endpoint", "model", "extra"} when a model needs its own request fields.
 */
function modelEntries(raw: string): ModelEntry[] {
  const s = raw.trim();
  if (s.startsWith("[")) {
    try {
      const list = JSON.parse(s) as ModelEntry[];
      return list.filter((e) => e && e.endpoint && e.model);
    } catch {
      console.error("[ai] AI_MODELS is not valid JSON");
      return [];
    }
  }
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((entry) => {
      const i = entry.indexOf(":");
      return i > 0
        ? { endpoint: entry.slice(0, i), model: entry.slice(i + 1) }
        : { endpoint: "default", model: entry };
    });
}

/**
 * The models to try, in order. Entries with an unknown endpoint are skipped (and logged).
 * A feature may have its own chain, AI_MODELS_<FEATURE> (e.g. AI_MODELS_RISKS), in the same
 * format; without it the feature uses AI_MODELS.
 */
export function aiTargets(feature?: string): Target[] {
  const own = feature ? process.env[`AI_MODELS_${feature.toUpperCase()}`]?.trim() : "";
  const list = modelEntries(own || process.env.AI_MODELS || "");
  if (!list.length) return [defaultTarget()];
  const out: Target[] = [];
  for (const { endpoint: name, model, extra } of list) {
    if (name === "default") {
      const t = defaultTarget(model);
      out.push({ ...t, extraBody: { ...t.extraBody, ...extra } });
      continue;
    }
    const ep = ENDPOINTS[name];
    if (!ep) {
      console.error(`[ai] unknown endpoint in AI_MODELS: ${name}`);
      continue;
    }
    out.push({
      label: `${name}:${model}`,
      provider: ep.provider,
      baseUrl: ep.baseUrl,
      apiKey: process.env[ep.keyVar],
      model,
      extraBody: extra ?? {},
    });
  }
  return out;
}

/** Models that have a key, in the configured order. */
function keyedTargets(feature?: string): Target[] {
  return aiTargets(feature).filter((t) => Boolean(t.apiKey));
}

/** Models that timed out, dropped the connection or failed on their side: label -> until (ms). */
const downUntil = new Map<string, number>();
const DOWN_MS = 5 * 60 * 1000;

/** A model failed on its side: for a few minutes the other models are asked first. */
export function markDown(label: string): void {
  downUntil.set(label, Date.now() + DOWN_MS);
}

/** A model answered: it is first in its place again. */
export function markUp(label: string): void {
  downUntil.delete(label);
}

/**
 * Models that have a key, in the configured order, except that a model which failed in the last
 * few minutes goes last: it stays a last resort and is not skipped.
 */
export function readyTargets(feature?: string): Target[] {
  const ready = keyedTargets(feature);
  // no clock read unless a model failed: pages call this while they are prerendered
  if (!downUntil.size) return ready;
  const now = Date.now();
  const down = (t: Target) => (downUntil.get(t.label) ?? 0) > now;
  return [...ready.filter((t) => !down(t)), ...ready.filter(down)];
}

/**
 * What is missing in the model setup, for the administrator: names of variables only, never
 * values. null when at least one model has a key.
 */
export function aiSetupProblem(): string | null {
  if (keyedTargets().length) return null;
  const targets = aiTargets();
  if (!targets.length)
    return "AI_MODELS lists no usable model (unknown endpoint or invalid JSON)";
  const missing = [
    ...new Set(
      targets.map((t) => {
        const name = t.label.split(":")[0];
        return name === "default" ? "AI_API_KEY" : (ENDPOINTS[name]?.keyVar ?? name);
      }),
    ),
  ];
  return `no model has a key: set ${missing.join(" or ")} (models: ${targets.map((t) => t.label).join(", ")})`;
}

// one line per feature per process: the page and the API route are separate bundles
const reported = ((globalThis as { __aiOffReported?: Set<string> }).__aiOffReported ??= new Set<string>());

/**
 * True when at least one model has a key. When none has, the administrator gets one clear line
 * in the server log per feature (fix-review-01 C1); users see only "service temporarily
 * unavailable".
 */
export function aiConfigured(feature = "ai"): boolean {
  const problem = aiSetupProblem();
  if (problem && !reported.has(feature)) {
    reported.add(feature);
    console.error(
      `[ai] ${feature} is off: ${problem}. Put the key in .env.local (see .env.example: AI_MODELS + NVIDIA_API_KEY, or AI_PROVIDER + AI_API_KEY + AI_MODEL) and restart the server.`,
    );
  }
  return !problem;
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
