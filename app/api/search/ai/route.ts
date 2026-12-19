import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { errorSummary } from "@/lib/ai/llm";
import { limited, requester } from "@/lib/ai/rate-limit";
import { aiSearch } from "@/lib/ai/search";

// AI_SEARCH_PER_10MIN=0 lifts the per-address limit.
const PER_WINDOW = Number(process.env.AI_SEARCH_PER_10MIN ?? 40);

/** A question in plain words → Armenian keyword queries → articles found by the index. */
export async function GET(request: NextRequest) {
  if (!aiConfigured("ai-search"))
    return Response.json({ error: "not_configured" }, { status: 503 });
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 3 || q.length > 500)
    return Response.json({ error: "bad_request" }, { status: 400 });
  if (limited("search", await requester(request.headers), PER_WINDOW))
    return Response.json({ error: "rate_limited" }, { status: 429 });
  try {
    const res = await aiSearch(q, { signal: request.signal });
    if (!res) return Response.json({ error: "failed" }, { status: 502 });
    return Response.json(res, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("[ai-search] failed:", errorSummary(err));
    return Response.json({ error: "failed" }, { status: 502 });
  }
}
