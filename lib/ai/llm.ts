import "server-only";

// One interface over the two kinds of model API (see client.ts): a structured answer at once,
// or streamed so that the text shows while it is written.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { fallbackParams, markDown, markUp, type Target } from "./client";
import {
  jsonInstruction,
  parseModelJson,
  sseData,
  stripThinking,
} from "./model-text";

export interface StructuredRequest<T> {
  system: string;
  user: string;
  schema: z.ZodObject & z.ZodType<T>;
  /** How much the model may think: low for query rewriting, medium for the answer. */
  effort: "low" | "medium";
  maxTokens: number;
  signal?: AbortSignal;
}

export interface StreamResult<T> {
  parsed: T | null;
  refused: boolean;
}

export interface Llm {
  /** The parsed answer, or null if the model's output could not be read. */
  json<T>(r: StructuredRequest<T>): Promise<T | null>;
  /** Yields the answer's JSON text as it grows; returns the parsed answer. */
  stream<T>(r: StructuredRequest<T>): AsyncGenerator<string, StreamResult<T>>;
}

/** Errors that mean the request was cancelled by the caller, not that the model failed. */
export function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return (
    Boolean(signal?.aborted) ||
    err instanceof Anthropic.APIUserAbortError ||
    (err instanceof Error && err.name === "AbortError")
  );
}

// --- Claude API -----------------------------------------------------------------------------

const g = globalThis as { __anthropic?: Map<string, Anthropic> };

function anthropicClient(t: Target): Anthropic {
  g.__anthropic ??= new Map();
  const key = `${t.baseUrl}|${t.apiKey}`;
  let c = g.__anthropic.get(key);
  if (!c) {
    c = new Anthropic({
      apiKey: t.apiKey,
      authToken: null,
      baseURL: t.baseUrl,
      timeout: 120_000,
      maxRetries: 2,
    });
    g.__anthropic.set(key, c);
  }
  return c;
}

const anthropic = (t: Target): Llm => ({
  async json(r) {
    const res = await anthropicClient(t).messages.parse(
      {
        model: t.model,
        max_tokens: r.maxTokens,
        system: r.system,
        output_config: { effort: r.effort, format: zodOutputFormat(r.schema) },
        messages: [{ role: "user", content: r.user }],
      },
      { signal: r.signal },
    );
    return (res.parsed_output ?? null) as never;
  },

  async *stream(r) {
    const model = t.model;
    const stream = anthropicClient(t).beta.messages.stream(
      {
        model,
        max_tokens: r.maxTokens,
        system: r.system,
        thinking: { type: "adaptive" },
        output_config: {
          effort: r.effort,
          format: betaZodOutputFormat(r.schema),
        },
        messages: [{ role: "user", content: r.user }],
        ...fallbackParams(model),
      },
      { signal: r.signal },
    );
    let text = "";
    for await (const event of stream) {
      if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        text += event.delta.text;
        yield text;
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") return { parsed: null, refused: true };
    if (!final.parsed_output)
      console.error("[ai] answer not parsed, stop_reason:", final.stop_reason);
    return {
      parsed: (final.parsed_output ?? null) as never,
      refused: false,
    };
  },
});

// --- OpenAI-compatible chat completions (NVIDIA NIM, DeepSeek, vLLM, …) ----------------------

/** AI_JSON_MODE: how the JSON shape is asked for. */
type JsonMode = "prompt" | "json_object" | "json_schema";

function jsonMode(): JsonMode {
  const m = process.env.AI_JSON_MODE;
  return m === "json_object" || m === "json_schema" ? m : "prompt";
}

/** Upper bound for max_tokens (many hosted models accept less than the answer asks for). */
function maxTokens(asked: number): number {
  const cap = Number(process.env.AI_MAX_TOKENS) || 16384;
  return Math.min(asked, cap);
}

const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 300_000;
const RETRIES = 2;

class ApiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`HTTP ${status}: ${body.slice(0, 300)}`);
  }
}

/** Targets whose server rejected reasoning_effort. */
const noEffort = new Set<string>();

async function post(
  t: Target,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${t.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        authorization: `Bearer ${t.apiKey ?? ""}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.any([
        AbortSignal.timeout(TIMEOUT_MS),
        ...(signal ? [signal] : []),
      ]),
    });
    if (res.ok) return res;
    const text = await res.text().catch(() => "");
    // A server that does not know reasoning_effort: ask again without it, and remember.
    if (
      res.status === 400 &&
      "reasoning_effort" in body &&
      /reasoning_effort/i.test(text)
    ) {
      noEffort.add(t.label);
      delete body.reasoning_effort;
      attempt--;
      continue;
    }
    const retry = res.status === 429 || res.status >= 500;
    if (!retry || attempt >= RETRIES) throw new ApiError(res.status, text);
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** attempt));
  }
}

function requestBody<T>(
  t: Target,
  r: StructuredRequest<T>,
): Record<string, unknown> {
  const mode = jsonMode();
  const format =
    mode === "json_schema"
      ? {
          response_format: {
            type: "json_schema",
            json_schema: { name: "answer", schema: r.schema.toJSONSchema() },
          },
        }
      : mode === "json_object"
        ? { response_format: { type: "json_object" } }
        : {};
  return {
    model: t.model,
    messages: [
      {
        role: "system",
        content: `${r.system}\n\n${jsonInstruction(r.schema)}`,
      },
      { role: "user", content: r.user },
    ],
    max_tokens: maxTokens(r.maxTokens),
    temperature: r.effort === "low" ? 0.3 : 0.6,
    // How long the model may reason: without a limit some models spend the whole budget on it.
    ...(noEffort.has(t.label) ? {} : { reasoning_effort: r.effort }),
    stream: true,
    ...format,
    ...t.extraBody,
  };
}

interface ChunkChoice {
  delta?: { content?: string | null; reasoning_content?: string | null };
  finish_reason?: string | null;
}

/** Reads the event stream; yields the visible content (reasoning is skipped) as it grows. */
async function* chat<T>(
  t: Target,
  r: StructuredRequest<T>,
): AsyncGenerator<string, { text: string; finish: string | null }> {
  try {
    const out = yield* chatOnce(t, r);
    markUp(t.label);
    return out;
  } catch (err) {
    // the model's side failed (timeout, connection, 429, 5xx), not the caller's abort or our request
    const ours = err instanceof ApiError && err.status !== 429 && err.status < 500;
    if (!r.signal?.aborted && !ours) markDown(t.label);
    throw err;
  }
}

async function* chatOnce<T>(
  t: Target,
  r: StructuredRequest<T>,
): AsyncGenerator<string, { text: string; finish: string | null }> {
  const res = await post(t, requestBody(t, r), r.signal);
  if (!res.body) throw new Error("empty response body");
  let buffer = "";
  let text = "";
  let finish: string | null = null;
  let reasoning = 0;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    const { events, rest } = sseData(buffer + chunk);
    buffer = rest;
    for (const data of events) {
      if (data === "[DONE]") continue;
      let choice: ChunkChoice | undefined;
      try {
        choice = (JSON.parse(data) as { choices?: ChunkChoice[] }).choices?.[0];
      } catch {
        continue;
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
      reasoning += choice?.delta?.reasoning_content?.length ?? 0;
      const piece = choice?.delta?.content;
      if (piece) {
        text += piece;
        yield stripThinking(text);
      }
    }
  }
  if (finish !== "stop")
    console.warn(
      `[ai] ${t.label}: finish=${finish}, reasoning ${reasoning} chars, answer ${text.length} chars`,
    );
  return { text, finish };
}

const openaiCompatible = (t: Target): Llm => ({
  async json(r) {
    const gen = chat(t, r);
    let res: IteratorResult<string, { text: string; finish: string | null }>;
    while (!(res = await gen.next()).done);
    const parsed = parseModelJson(res.value.text, r.schema);
    if (!parsed)
      console.error(
        `[ai] ${t.label}: output not parsed, finish:`,
        res.value.finish,
        `${res.value.text.length} chars`,
        JSON.stringify(res.value.text.slice(0, 300)),
        "…",
        JSON.stringify(res.value.text.slice(-300)),
      );
    return parsed;
  },

  async *stream(r) {
    const gen = chat(t, r);
    let res: IteratorResult<string, { text: string; finish: string | null }>;
    while (!(res = await gen.next()).done) yield res.value;
    const { text, finish } = res.value;
    if (finish === "content_filter") return { parsed: null, refused: true };
    const parsed = parseModelJson(text, r.schema);
    if (!parsed)
      console.error(
        `[ai] ${t.label}: answer not parsed, finish:`,
        finish,
        JSON.stringify(text.slice(0, 600)),
      );
    return { parsed, refused: false };
  },
});

export function llm(t: Target): Llm {
  return t.provider === "openai-compatible"
    ? openaiCompatible(t)
    : anthropic(t);
}

/** Short description of an error for the log: never the request, which may hold the key. */
export function errorSummary(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `HTTP ${err.status}`;
  if (err instanceof ApiError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

/** The model API itself is out of quota or throttling us (after its own retries). */
export function isRateLimited(err: unknown): boolean {
  return (
    (err instanceof Anthropic.APIError || err instanceof ApiError) &&
    err.status === 429
  );
}
