import "server-only";

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CHANGE_REVIEWS, SAFE_CHANGE_ID, readChangeReviews } from "./file-source";
import type { ChangeReview, ExplainedChange } from "./types";

// Step 18: the lawyer's queue of explained changes (/admin/review?tab=changes): cards of high
// importance for some profile. Prototype only, like the other review tabs: ADMIN_REVIEW=1 and
// requests from this machine.
const DIR = path.join(process.cwd(), "public", "data", "explained");

async function readCard(id: string): Promise<ExplainedChange | null> {
  if (!SAFE_CHANGE_ID.test(id)) return null;
  try {
    return JSON.parse(await readFile(path.join(DIR, `${id}.json`), "utf-8")) as ExplainedChange;
  } catch {
    return null;
  }
}

export interface ChangeQueueRow {
  card: ExplainedChange;
  review: ChangeReview | null;
}

/** Queued cards (with an explanation), those not yet decided first, newest first. */
export async function getChangeQueue(): Promise<ChangeQueueRow[]> {
  let ids: string[] = [];
  try {
    const index = JSON.parse(await readFile(path.join(DIR, "index.json"), "utf-8")) as {
      id: string;
      explained: boolean;
    }[];
    ids = index.filter((r) => r.explained).map((r) => r.id);
  } catch {
    return [];
  }
  const [cards, reviews] = await Promise.all([Promise.all(ids.map(readCard)), readChangeReviews()]);
  return cards
    .filter((c): c is ExplainedChange => !!c && !!c.queue)
    .map((card) => ({ card, review: reviews[card.id] ?? null }))
    .sort(
      (a, b) =>
        Number(!!a.review) - Number(!!b.review) || b.card.date.localeCompare(a.card.date) || a.card.id.localeCompare(b.card.id),
    );
}

export async function saveChangeDecision(
  id: string,
  d: Omit<ChangeReview, "at">,
): Promise<ChangeReview | null> {
  const card = await readCard(id);
  if (!card) return null;
  const review: ChangeReview = { ...d, at: new Date().toISOString() };
  const reviews = await readChangeReviews();
  reviews[id] = review;
  const sorted = Object.fromEntries(Object.entries(reviews).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(CHANGE_REVIEWS, `${JSON.stringify(sorted, null, 1)}\n`, "utf-8");
  return review;
}
