import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { ask } from "@/lib/ai/ask";
import { aiConfigured } from "@/lib/ai/client";
import { errorSummary, isRateLimited } from "@/lib/ai/llm";
import { loadAct } from "@/lib/ai/context";
import type { AskEvent } from "@/lib/ai/schema";
import { queryLang } from "@/lib/search/engine";

// Each question costs model tokens; a simple per-address limit keeps a prototype from being
// drained by one client. In memory, per process.
const WINDOW_MS = 10 * 60_000;
// ASK_PER_10MIN=0 lifts the limit (the evaluation script sends 30 questions in a row).
const PER_WINDOW = Number(process.env.ASK_PER_10MIN ?? 20);
const g = globalThis as { __askHits?: Map<string, number[]> };

function limited(ip: string): boolean {
  g.__askHits ??= new Map();
  const now = Date.now();
  const hits = (g.__askHits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  hits.push(now);
  g.__askHits.set(ip, hits);
  return PER_WINDOW > 0 && hits.length > PER_WINDOW;
}

const fail = (
  code: Extract<AskEvent, { t: "error" }>["code"],
  status: number,
) => Response.json({ t: "error", code } satisfies AskEvent, { status });

/** The AI lawyer: answers as a stream of JSON lines (status, drafts, the checked answer). */
export async function POST(request: NextRequest) {
  if (!aiConfigured()) return fail("not_configured", 503);
  let body: { question?: unknown; locale?: unknown; actId?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", 400);
  }
  const question =
    typeof body.question === "string" ? body.question.trim() : "";
  if (question.length < 3 || question.length > 2000)
    return fail("bad_request", 400);
  const locale =
    routing.locales.find((l) => l === body.locale) ?? routing.defaultLocale;
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(ip)) return fail("rate_limited", 429);

  let scope: number[] | undefined;
  if (typeof body.actId === "number") {
    const act = await loadAct(body.actId);
    if (!act) return fail("bad_request", 400);
    const hyId = act.lang === "hy" ? act.arlis_id : act.original_id;
    const hy = await loadAct(hyId);
    scope = [
      hyId,
      ...Object.values(hy?.translations ?? {}).filter((x): x is number => !!x),
    ];
  }

  const encoder = new TextEncoder();
  const signal = request.signal;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AskEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      try {
        for await (const e of ask({
          question,
          lang: queryLang(question),
          locale,
          scope,
          signal,
        }))
          send(e);
      } catch (err) {
        if (!signal.aborted) {
          console.error("[ask] failed:", errorSummary(err));
          send({
            t: "error",
            code: isRateLimited(err) ? "rate_limited" : "failed",
          });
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
