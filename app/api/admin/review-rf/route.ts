import type { NextRequest } from "next/server";
import { auditReview, reviewerFor } from "@/lib/auth/review-access";
import { saveRfDecision } from "@/lib/data/review-rf";

// The lawyer's decision on one row of the RA-RF map (step 16).
// Editors and admins only (lib/auth/review-access.ts); the decision is recorded under their account.

const clip = (v: unknown, n: number) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const action =
    body.action === "confirm" || body.action === "reject" ? body.action : null;
  const who = await reviewerFor(request, clip(body.reviewer, 80));
  if ("error" in who) return who.error;
  const reviewer = who.reviewer;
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
  await auditReview(who.user, `review_rf:${action}`, clip(body.key, 40));
  return Response.json({ ok: true, action: saved.action });
}
