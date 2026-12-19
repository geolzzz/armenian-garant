import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { semanticInDocument } from "@/lib/ai/doc-search";
import { errorSummary } from "@/lib/ai/llm";
import { limited, requester } from "@/lib/ai/rate-limit";

// AI_SEARCH_PER_10MIN=0 lifts the per-address limit (shared with the AI search of step 04).
const PER_WINDOW = Number(process.env.AI_SEARCH_PER_10MIN ?? 40);

/** Search by meaning inside one act: up to 5 articles, each with a one-line reason. */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/acts/[id]/semantic">,
) {
  if (!aiConfigured("semantic-search"))
    return Response.json({ error: "not_configured" }, { status: 503 });
  const { id } = await ctx.params;
  const actId = Number(id);
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (!Number.isInteger(actId) || q.length < 3 || q.length > 300)
    return Response.json({ error: "bad_request" }, { status: 400 });
  if (limited("search", await requester(request.headers), PER_WINDOW))
    return Response.json({ error: "rate_limited" }, { status: 429 });
  try {
    const matches = await semanticInDocument(actId, q, request.signal);
    if (!matches) return Response.json({ error: "failed" }, { status: 502 });
    return Response.json(
      { matches },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("[doc-search] failed:", errorSummary(err));
    return Response.json({ error: "failed" }, { status: 502 });
  }
}
