import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { ask } from "@/lib/ai/ask";
import { aiConfigured } from "@/lib/ai/client";
import { errorSummary, isRateLimited } from "@/lib/ai/llm";
import { loadAct } from "@/lib/ai/context";
import { limited, requester } from "@/lib/ai/rate-limit";
import type { AskEvent } from "@/lib/ai/schema";
import { queryLang } from "@/lib/search/engine";

// ASK_PER_10MIN=0 lifts the limit (the evaluation script sends 30 questions in a row).
const PER_WINDOW = Number(process.env.ASK_PER_10MIN ?? 20);

const fail = (
  code: Extract<AskEvent, { t: "error" }>["code"],
  status: number,
) => Response.json({ t: "error", code } satisfies AskEvent, { status });

/** The AI lawyer: answers as a stream of JSON lines (status, drafts, the checked answer). */
export async function POST(request: NextRequest) {
  if (!aiConfigured("ask")) return fail("not_configured", 503);
  let body: {
    question?: unknown;
    locale?: unknown;
    actId?: unknown;
    focus?: unknown;
    mode?: unknown;
    clarify?: unknown;
  };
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
  if (limited("ask", await requester(request.headers), PER_WINDOW))
    return fail("rate_limited", 429);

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

  // "Ask AI about this fragment": the article the question is about goes first in the sources.
  const focus =
    typeof body.focus === "string" && /^\d+:art[\d.]+$/.test(body.focus)
      ? body.focus
      : undefined;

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
          focus,
          mode:
            body.mode === "tax" || body.mode === "practice"
              ? body.mode
              : "general",
          // Clients that can show a clarifying question ask for one; scripts get answers.
          mayClarify: body.clarify === true,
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
