import type { NextRequest } from "next/server";
import {
  adminReviewEnabled,
  saveDecision,
  type ReviewAction,
} from "@/lib/data/review";

// The lawyer's decision on an editorial answer (step 12.3). Prototype only: no authorisation,
// so it answers only when ADMIN_REVIEW=1 and the request comes from this machine.
const ACTIONS: ReviewAction[] = ["approve", "fix", "reject"];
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
  const action = ACTIONS.find((a) => a === body.action);
  const reviewer = clip(body.reviewer, 80);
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
  return Response.json({ ok: true, status: saved.status });
}
