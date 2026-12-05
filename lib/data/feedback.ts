import "server-only";

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

/**
 * Reader feedback: error reports on a text and "useful?" votes (step 02). The prototype appends
 * JSON lines to data/feedback/YYYY-MM-DD.jsonl (git-ignored); step 15 moves this to the database.
 * Nothing that identifies the reader is stored: no address, no account.
 */
export interface FeedbackEntry {
  kind: "error" | "useful";
  /** Page path the reader was on (no query string). */
  page: string;
  /** What is rated or reported: "act:233594", "act:233594:art12", "answer:<hash>". */
  target: string | null;
  /** useful: true / false; error: null. */
  vote: boolean | null;
  message: string;
  /** Text the reader selected when reporting an error. */
  quote: string | null;
  locale: string;
}

const DIR = path.join(process.cwd(), "data", "feedback");

export async function saveFeedback(entry: FeedbackEntry): Promise<void> {
  const at = new Date().toISOString();
  await mkdir(DIR, { recursive: true });
  await appendFile(
    path.join(DIR, `${at.slice(0, 10)}.jsonl`),
    `${JSON.stringify({ at, ...entry })}\n`,
    "utf-8",
  );
}
