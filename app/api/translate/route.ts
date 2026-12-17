import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { errorSummary } from "@/lib/ai/llm";
import { limited, requester } from "@/lib/ai/rate-limit";
import type { TranslateEvent } from "@/lib/ai/schema";
import { translateText } from "@/lib/ai/translate";
import type { Lang } from "@/lib/data/types";

// TRANSLATE_PER_10MIN=0 lifts the per-address limit.
const PER_WINDOW = Number(process.env.TRANSLATE_PER_10MIN ?? 30);
const MAX_CHARS = 20_000;
const LANGS: Lang[] = ["hy", "ru", "en"];

const fail = (
  code: Extract<TranslateEvent, { t: "error" }>["code"],
  status: number,
) => Response.json({ t: "error", code } satisfies TranslateEvent, { status });

/** AI translation of a text: streamed as JSON lines, one per piece of the text. */
export async function POST(request: NextRequest) {
  if (!aiConfigured("translate")) return fail("not_configured", 503);
  let body: { text?: unknown; to?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", 400);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const to = LANGS.find((l) => l === body.to);
  if (!to || text.length < 2 || text.length > MAX_CHARS)
    return fail("bad_request", 400);
  if (limited("translate", await requester(request.headers), PER_WINDOW))
    return fail("rate_limited", 429);

  const encoder = new TextEncoder();
  const signal = request.signal;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: TranslateEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      try {
        for await (const e of translateText(text, to, signal)) send(e);
      } catch (err) {
        if (!signal.aborted) {
          console.error("[translate] failed:", errorSummary(err));
          send({ t: "error", code: "failed" });
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
