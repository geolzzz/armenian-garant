import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { errorSummary } from "@/lib/ai/llm";
import { limited, requester } from "@/lib/ai/rate-limit";
import { analyzeContract } from "@/lib/check/risks";

// Step 17: risk analysis of a contract for one of its parties, by RA law. The text comes from the
// first stage (/api/check/risks/detect) and is dropped with the response: nothing is stored, the
// log gets counters only.
const PER_WINDOW = Number(process.env.RISKS_PER_10MIN ?? 10);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 400_000;

export async function POST(request: NextRequest) {
  if (!aiConfigured("risks"))
    return Response.json({ error: "not_configured" }, { status: 503 });
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (body.consent !== true)
    return Response.json({ error: "consent" }, { status: 400 });
  const paragraphs = Array.isArray(body.paragraphs)
    ? body.paragraphs.filter((p): p is string => typeof p === "string")
    : [];
  const chars = paragraphs.reduce((n, p) => n + p.length, 0);
  if (!paragraphs.length)
    return Response.json({ error: "empty" }, { status: 400 });
  if (chars > MAX_TEXT || paragraphs.length > 5000)
    return Response.json({ error: "too_large" }, { status: 413 });
  const type = typeof body.type === "string" ? body.type : "";
  const role = typeof body.role === "string" ? body.role : "";
  const today = new Date().toISOString().slice(0, 10);
  const date =
    typeof body.date === "string" && ISO.test(body.date) ? body.date : today;
  const lang = body.lang === "hy" || body.lang === "en" ? body.lang : "ru";
  if (limited("risks", await requester(request.headers), PER_WINDOW))
    return Response.json({ error: "rate_limited" }, { status: 429 });
  try {
    const res = await analyzeContract({
      paragraphs,
      type,
      role,
      date,
      lang,
      signal: request.signal,
    });
    if ("error" in res)
      return Response.json(res, { status: res.error === "failed" ? 502 : 400 });
    console.log(
      `[risks] ${type} ${res.chars} chars: ${res.counts.critical}/${res.counts.major}/${res.counts.minor}, dropped ${res.dropped}, ${res.ms} ms`,
    );
    return Response.json(res, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (!request.signal.aborted)
      console.error("[risks] failed:", errorSummary(err));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
