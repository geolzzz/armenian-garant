import type { NextRequest } from "next/server";
import { clientIp, limited } from "@/lib/ai/rate-limit";
import { saveFeedback } from "@/lib/data/feedback";

const PER_WINDOW = Number(process.env.FEEDBACK_PER_10MIN ?? 30);
const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** Stores an error report or a "useful?" vote (see lib/data/feedback.ts). */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const kind =
    body.kind === "error" || body.kind === "useful" ? body.kind : null;
  const message = str(body.message, 4000);
  const vote = typeof body.vote === "boolean" ? body.vote : null;
  const page = str(body.page, 300).split("?")[0];
  const target = str(body.target, 120);
  if (
    !kind ||
    !page.startsWith("/") ||
    (kind === "error" && message.length < 3) ||
    (kind === "useful" && vote === null) ||
    (target && !/^[a-z]+:[\w:.-]+$/.test(target))
  )
    return Response.json({ ok: false }, { status: 400 });
  if (limited("feedback", clientIp(request.headers), PER_WINDOW))
    return Response.json({ ok: false }, { status: 429 });
  await saveFeedback({
    kind,
    page,
    target: target || null,
    vote: kind === "useful" ? vote : null,
    message,
    quote: str(body.quote, 2000) || null,
    locale: str(body.locale, 5),
  });
  return Response.json({ ok: true });
}
