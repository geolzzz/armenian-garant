import type { NextRequest } from "next/server";
import { saveChecklistDecision } from "@/lib/data/checklists";
import { adminReviewEnabled } from "@/lib/data/review";

// The lawyer's decision on a contract checklist (step 17). Prototype only: no authorisation, so it
// answers only when ADMIN_REVIEW=1 and the request comes from this machine.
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
    body.action === "approve" || body.action === "reject" ? body.action : null;
  const reviewer = clip(body.reviewer, 80);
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
  return Response.json({ ok: true, status: saved.status });
}
