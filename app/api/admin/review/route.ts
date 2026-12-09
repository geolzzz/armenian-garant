import type { NextRequest } from "next/server";
import { auditReview, reviewerFor } from "@/lib/auth/review-access";
import {
  saveDecision,
  type ReviewAction,
} from "@/lib/data/review";

// The lawyer's decision on an editorial answer (step 12.3).
// Editors and admins only (lib/auth/review-access.ts); the decision is recorded under their account.
const ACTIONS: ReviewAction[] = ["approve", "fix", "reject"];

const clip = (v: unknown, n: number) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const action = ACTIONS.find((a) => a === body.action);
  const who = await reviewerFor(request, clip(body.reviewer, 80));
  if ("error" in who) return who.error;
  const reviewer = who.reviewer;
  const comment = clip(body.comment, 4000);
  if (!action || !reviewer || (action === "reject" && !comment))
    return Response.json({ ok: false }, { status: 400 });
  const lang =
    body.lang === "hy" || body.lang === "ru" || body.lang === "en"
      ? body.lang
      : undefined;
  const saved = await saveDecision(clip(body.id, 80), {
    action,
    reviewer,
    comment,
    lang,
    short: clip(body.short, 4000) || undefined,
    full: clip(body.full, 20000) || undefined,
  });
  if (!saved) return Response.json({ ok: false }, { status: 404 });
  await auditReview(who.user, `review:${action}`, clip(body.id, 80));
  return Response.json({ ok: true, status: saved.status });
}
