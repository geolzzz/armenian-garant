import "server-only";

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { RF_EDITS, readRfEdits } from "./file-source";
import type { RfArticle, RfConcordance, RfConcordanceEdit } from "./types";

// Step 16: the lawyer's review of the RA-RF map (/admin/review?tab=rf). Prototype only, like the
// review of answers: ADMIN_REVIEW=1 and requests from this machine.
const MAP = path.join(process.cwd(), "public", "data", "rf", "concordance.json");
const ARTICLES = path.join(process.cwd(), "public", "data", "rf", "articles.json");
const SAFE_KEY = /^\d+:art[\w.-]{1,20}$/;

export interface RfQueueRow {
  /** The model's row as built (matches not yet narrowed by the lawyer). */
  row: RfConcordance;
  edit: RfConcordanceEdit | null;
  /** The lowest confidence among the model's matches (1 when it found none). */
  confidence: number;
}

async function readMap(): Promise<Record<string, RfConcordance>> {
  try {
    return JSON.parse(await readFile(MAP, "utf-8")) as Record<string, RfConcordance>;
  } catch {
    return {};
  }
}

/**
 * Rows of the map, those waiting for the lawyer first (a partial match of low confidence, by
 * confidence), then the rest of the partial matches, then full ones, then rows without a match.
 */
export async function getRfReviewQueue(): Promise<RfQueueRow[]> {
  const [map, edits] = await Promise.all([readMap(), readRfEdits()]);
  const rank = (q: RfQueueRow) =>
    q.edit ? 4 : q.row.review ? 0 : q.row.match === "partial" ? 1 : q.row.match === "full" ? 2 : 3;
  return Object.entries(map)
    .map(([key, row]) => ({
      row: { ...row, ra_base: row.ra_base ?? key },
      edit: edits[key] ?? null,
      confidence: row.matches.length ? Math.min(...row.matches.map((m) => m.confidence)) : 1,
    }))
    .sort((a, b) => rank(a) - rank(b) || a.confidence - b.confidence);
}

export async function getRfArticleTexts(addresses: string[]): Promise<Record<string, RfArticle>> {
  try {
    const all = JSON.parse(await readFile(ARTICLES, "utf-8")) as Record<string, RfArticle>;
    return Object.fromEntries(addresses.filter((a) => all[a]).map((a) => [a, all[a]]));
  } catch {
    return {};
  }
}

export async function saveRfDecision(
  key: string,
  d: Omit<RfConcordanceEdit, "at">,
): Promise<RfConcordanceEdit | null> {
  if (!SAFE_KEY.test(key)) return null;
  const row = (await readMap())[key];
  if (!row) return null;
  const allowed = new Set(row.matches.map((m) => m.rf));
  const edit: RfConcordanceEdit = {
    ...d,
    rf_addresses: d.action === "confirm" ? d.rf_addresses.filter((a) => allowed.has(a)) : [],
    at: new Date().toISOString(),
  };
  if (edit.action === "confirm" && !edit.rf_addresses.length) edit.action = "reject";
  const edits = await readRfEdits();
  edits[key] = edit;
  const sorted = Object.fromEntries(Object.entries(edits).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(RF_EDITS, `${JSON.stringify(sorted, null, 1)}\n`, "utf-8");
  return edit;
}
