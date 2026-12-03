// Reading structured answers out of plain model text, for APIs without a native structured
// output (OpenAI-compatible chat completions). Pure functions, no server dependencies.
import { z } from "zod";

/** Removes reasoning written inline as <think>…</think> (an unclosed block is cut to the end). */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trimStart();
}

/**
 * The first complete top-level JSON object in a text: models sometimes wrap it in a ```json fence
 * or add a sentence before or after it.
 */
export function firstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * Parses and validates a model's JSON answer. Array fields the model left out are taken as
 * empty: "no caveats" is often expressed by omitting the field.
 */
export function parseModelJson<T>(
  text: string,
  schema: z.ZodType<T>,
): T | null {
  const raw = firstJsonObject(stripThinking(text));
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (schema instanceof z.ZodObject && value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const [k, field] of Object.entries(schema.shape))
      if (obj[k] === undefined && field instanceof z.ZodArray) obj[k] = [];
  }
  const res = schema.safeParse(value);
  return res.success ? res.data : null;
}

/** Instruction appended to the system prompt: the shape the answer must have. */
export function jsonInstruction(schema: z.ZodType): string {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  return [
    "Output format: reply with one JSON object and nothing else (no prose, no code fence).",
    "It must match this JSON Schema:",
    JSON.stringify(json),
  ].join("\n");
}

/**
 * Splits a chunk of a server-sent event stream into complete `data:` payloads; returns them and
 * the unfinished rest to prepend to the next chunk.
 */
export function sseData(buffer: string): { events: string[]; rest: string } {
  const lines = buffer.split(/\r?\n/);
  const rest = lines.pop() ?? "";
  const events: string[] = [];
  for (const line of lines)
    if (line.startsWith("data:")) events.push(line.slice(5).trim());
  return { events, rest };
}
