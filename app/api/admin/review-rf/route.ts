import type { NextRequest } from "next/server";
import { adminReviewEnabled } from "@/lib/data/review";
import { saveRfDecision } from "@/lib/data/review-rf";

// The lawyer's decision on one row of the RA-RF map (step 16). Prototype only: no authorisation,
// so it answers only when ADMIN_REVIEW=1 and the request comes from this machine.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const clip = (v: unknown, n: number) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";

export async function POST(request: NextRequest) {
  if (!adminReviewEnabled() || !LOCAL.test(request.headers.get("host") ?? ""))
    return new Response("Not found", { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const action =
    body.action === "confirm" || body.action === "reject" ? body.action : null;
  const reviewer = clip(body.reviewer, 80);
  const comment = clip(body.comment, 2000);
  const keep = Array.isArray(body.rf_addresses)
    ? body.rf_addresses
        .filter((a): a is string => typeof a === "string")
        .slice(0, 10)
    : [];
  if (!action || !reviewer || (action === "reject" && !comment))
    return Response.json({ ok: false }, { status: 400 });
  const saved = await saveRfDecision(clip(body.key, 40), {
    action,
    reviewer,
    comment,
    rf_addresses: keep,
  });
  if (!saved) return Response.json({ ok: false }, { status: 404 });
  return Response.json({ ok: true, action: saved.action });
}
