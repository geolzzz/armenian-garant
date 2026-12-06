import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";

// Feedback on answers: one JSON line per vote in data/feedback/YYYY-MM.jsonl (a file in the
// prototype, a table after step 13). No personal data is stored: no address, no account.
const DIR = path.join(process.cwd(), "data", "feedback");

const clip = (v: unknown, n: number) =>
  typeof v === "string" ? v.slice(0, n) : "";

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const verdict =
    body.verdict === "useful" || body.verdict === "inaccurate"
      ? body.verdict
      : null;
  if (!verdict) return Response.json({ ok: false }, { status: 400 });
  const entry = {
    at: new Date().toISOString(),
    answer_id: clip(body.answerId, 64),
    verdict,
    comment: clip(body.comment, 2000),
    question: clip(body.question, 2000),
    citations: Array.isArray(body.citations)
      ? body.citations.slice(0, 40).map((c) => clip(c, 80))
      : [],
    locale: clip(body.locale, 5),
  };
  await mkdir(DIR, { recursive: true });
  await appendFile(
    path.join(DIR, `${entry.at.slice(0, 7)}.jsonl`),
    `${JSON.stringify(entry)}\n`,
  );
  return Response.json({ ok: true });
}
