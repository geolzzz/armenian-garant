import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { compareRf } from "@/lib/ai/compare-rf";
import { errorSummary } from "@/lib/ai/llm";
import { limited, requester } from "@/lib/ai/rate-limit";
import type { Lang } from "@/lib/data/types";

// COMPARE_RF_PER_10MIN=0 lifts the per-address limit.
const PER_WINDOW = Number(process.env.COMPARE_RF_PER_10MIN ?? 20);
const LANGS: Lang[] = ["hy", "ru", "en"];

/** Step 16: an Armenian article compared with Russian law (for comparison only). */
export async function POST(request: NextRequest) {
  if (!aiConfigured("compare-rf"))
    return Response.json({ status: "not_configured" }, { status: 503 });
  let body: { address?: unknown; lang?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ status: "bad_request" }, { status: 400 });
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  const lang = LANGS.find((l) => l === body.lang) ?? "ru";
  if (!/^\d+:art[\w.-]+$/.test(address))
    return Response.json({ status: "bad_request" }, { status: 400 });
  if (limited("compare-rf", await requester(request.headers), PER_WINDOW))
    return Response.json({ status: "rate_limited" }, { status: 429 });
  try {
    const res = await compareRf(address, lang, request.signal);
    return Response.json(res, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (!request.signal.aborted)
      console.error("[compare-rf] failed:", errorSummary(err));
    return Response.json({ status: "failed" }, { status: 500 });
  }
}
