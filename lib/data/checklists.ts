import "server-only";

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Step 17: contract checklists (data/checklists/{type}.json, scripts/checklists/build.py). The
// analysis uses only checklists a lawyer approved; CHECKLISTS_ALLOW_DRAFT=1 lets a test run use
// drafts, and the report then says so.
const DIR = path.join(process.cwd(), "data", "checklists");
const SAFE = /^[a-z_]{1,40}$/;

type L3 = Record<"hy" | "ru" | "en", string>;

export interface ChecklistItem {
  id: string;
  kind: "essential" | "form" | "imperative" | "protective";
  side: string | null;
  text: L3;
  address: string | null;
  quote: string | null;
  practice: boolean;
}

export interface Checklist {
  type: string;
  title: L3;
  roles: { id: string; title: L3 }[];
  acts: number[];
  items: ChecklistItem[];
  status: "draft" | "approved" | "rejected";
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_comment: string | null;
  generated_by: string;
  generated_at: string;
  dropped?: number;
}

export function draftsAllowed(): boolean {
  return process.env.CHECKLISTS_ALLOW_DRAFT === "1";
}

export async function getChecklists(): Promise<Checklist[]> {
  let names: string[];
  try {
    names = (await readdir(DIR)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: Checklist[] = [];
  for (const n of names.sort()) {
    try {
      out.push(JSON.parse(await readFile(path.join(DIR, n), "utf-8")) as Checklist);
    } catch {
      // a broken file is skipped, the others still work
    }
  }
  return out;
}

export async function getChecklist(type: string): Promise<Checklist | null> {
  if (!SAFE.test(type)) return null;
  try {
    return JSON.parse(await readFile(path.join(DIR, `${type}.json`), "utf-8")) as Checklist;
  } catch {
    return null;
  }
}

export function usable(c: Checklist): boolean {
  return c.status === "approved" || (draftsAllowed() && c.status === "draft");
}

/** The lawyer's decision on a checklist: approve (optionally without some items) or reject. */
export async function saveChecklistDecision(
  type: string,
  d: { action: "approve" | "reject"; reviewer: string; comment: string; remove: string[] },
): Promise<Checklist | null> {
  const c = await getChecklist(type);
  if (!c) return null;
  const remove = new Set(d.remove);
  c.items = c.items.filter((i) => !remove.has(i.id));
  c.status = d.action === "approve" ? "approved" : "rejected";
  c.reviewed_by = d.reviewer;
  c.reviewed_at = new Date().toISOString();
  c.review_comment = d.comment || null;
  await writeFile(path.join(DIR, `${type}.json`), `${JSON.stringify(c, null, 1)}\n`, "utf-8");
  return c;
}
