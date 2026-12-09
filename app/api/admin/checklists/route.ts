import type { NextRequest } from "next/server";
import { auditReview, reviewerFor } from "@/lib/auth/review-access";
import { saveChecklistDecision } from "@/lib/data/checklists";

// The lawyer's decision on a contract checklist (step 17).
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
    body.action === "approve" || body.action === "reject" ? body.action : null;
  const who = await reviewerFor(request, clip(body.reviewer, 80));
  if ("error" in who) return who.error;
  const reviewer = who.reviewer;
  const comment = clip(body.comment, 2000);
  const remove = Array.isArray(body.remove)
    ? body.remove
        .filter((x): x is string => typeof x === "string")
        .slice(0, 100)
    : [];
  if (!action || !reviewer || (action === "reject" && !comment))
    return Response.json({ ok: false }, { status: 400 });
  const saved = await saveChecklistDecision(clip(body.type, 40), {
    action,
    reviewer,
    comment,
    remove,
  });
  if (!saved) return Response.json({ ok: false }, { status: 404 });
  await auditReview(who.user, `checklist:${action}`, clip(body.type, 40));
  return Response.json({ ok: true, status: saved.status });
}
