import "server-only";

import { appendFile, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FaqAnswer, FaqStatus } from "./types";

/**
 * The lawyer's review of editorial answers (step 12.3). Prototype only: it reads and writes the
 * working files in faq/answers and is switched on with ADMIN_REVIEW=1 on a local machine. There is
 * no authorisation, so it must never be enabled on a public server; step 15 moves it behind
 * accounts and roles. Decisions are also appended to faq/review_log.jsonl, the source of
 * lib/ai/prompts/known_errors.md (scripts/verify/known_errors.py).
 */

export type ReviewSeverity = "critical" | "major" | "minor" | "unknown";

export interface ReviewIssue {
  severity: ReviewSeverity;
  type: string;
  text: string;
  address?: string;
}

export interface ReviewedAnswer extends Omit<FaqAnswer, "status"> {
  status: FaqStatus;
  score: number;
  fix_reasons?: string[];
  reviewed_at?: string | null;
  lawyer_comment?: string | null;
  review?: {
    by: string;
    at: string;
    citations: string[];
    practice: string[];
    issues: ReviewIssue[];
  };
}

export interface QueueItem {
  id: string;
  question: ReviewedAnswer["question"];
  status: ReviewedAnswer["status"];
  score: number;
  critical: number;
  major: number;
  minor: number;
  hasAnswer: boolean;
  priority: number;
}

export type ReviewAction = "approve" | "fix" | "reject";

const DIR = path.join(process.cwd(), "faq", "answers");
const LOG = path.join(process.cwd(), "faq", "review_log.jsonl");
const SAFE_ID = /^[a-z0-9-]{1,80}$/;
const WEIGHT: Record<ReviewSeverity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
  unknown: 1,
};

export function adminReviewEnabled(): boolean {
  return process.env.ADMIN_REVIEW === "1";
}

async function readAnswer(id: string): Promise<ReviewedAnswer | null> {
  if (!SAFE_ID.test(id)) return null;
  try {
    return JSON.parse(
      await readFile(path.join(DIR, `${id}.json`), "utf-8"),
    ) as ReviewedAnswer;
  } catch {
    return null;
  }
}

/** Answers waiting for the lawyer: question score × severity of the reviewer's remarks. */
export async function getReviewQueue(): Promise<QueueItem[]> {
  const names = (await readdir(DIR)).filter((n) => n.endsWith(".json"));
  const items: QueueItem[] = [];
  for (const name of names) {
    const a = await readAnswer(name.slice(0, -5));
    if (!a) continue;
    const issues = a.review?.issues ?? [];
    const count = (s: ReviewSeverity) =>
      issues.filter((i) => i.severity === s).length;
    const weight =
      1 + issues.reduce((sum, i) => sum + (WEIGHT[i.severity] ?? 1), 0);
    items.push({
      id: a.id,
      question: a.question,
      status: a.status,
      score: a.score ?? 0,
      critical: count("critical"),
      major: count("major"),
      minor: count("minor"),
      hasAnswer: a.norms.length > 0,
      priority: Math.round((a.score ?? 0) * weight),
    });
  }
  return items.sort((x, y) => y.priority - x.priority);
}

export function getReviewItem(id: string): Promise<ReviewedAnswer | null> {
  return readAnswer(id);
}

export interface Decision {
  action: ReviewAction;
  reviewer: string;
  comment: string;
  /** For "fix": corrected texts in one language. */
  lang?: "hy" | "ru" | "en";
  short?: string;
  full?: string;
}

export async function saveDecision(
  id: string,
  d: Decision,
): Promise<ReviewedAnswer | null> {
  const a = await readAnswer(id);
  if (!a) return null;
  const at = new Date().toISOString();
  if (d.action === "fix" && d.lang) {
    if (d.short) a.short_answer = { ...a.short_answer, [d.lang]: d.short };
    if (d.full) a.full_answer = { ...a.full_answer, [d.lang]: d.full };
  }
  a.status = d.action === "reject" ? "rejected" : "lawyer_approved";
  a.reviewed_by = d.reviewer;
  a.reviewed_at = at;
  a.lawyer_comment = d.comment || null;
  await writeFile(
    path.join(DIR, `${id}.json`),
    JSON.stringify(a, null, 1),
    "utf-8",
  );
  await appendFile(
    LOG,
    `${JSON.stringify({
      at,
      id,
      action: d.action,
      reviewer: d.reviewer,
      comment: d.comment,
      edited: d.action === "fix" ? d.lang : null,
      reviewer_issues: (a.review?.issues ?? []).map((i) => i.type),
    })}\n`,
    "utf-8",
  );
  return a;
}

export interface ReviewStats {
  total: number;
  byStatus: Record<string, number>;
  issueTypes: [string, number][];
  comments: { id: string; action: string; comment: string }[];
}

export async function getReviewStats(queue: QueueItem[]): Promise<ReviewStats> {
  const byStatus: Record<string, number> = {};
  for (const q of queue) byStatus[q.status] = (byStatus[q.status] ?? 0) + 1;
  const types = new Map<string, number>();
  for (const q of queue) {
    const a = await readAnswer(q.id);
    for (const i of a?.review?.issues ?? [])
      if (i.severity === "critical" || i.severity === "major")
        types.set(i.type, (types.get(i.type) ?? 0) + 1);
  }
  let comments: ReviewStats["comments"] = [];
  try {
    comments = (await readFile(LOG, "utf-8"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((e) => e.comment)
      .slice(-20)
      .reverse();
  } catch {
    // no decisions yet
  }
  return {
    total: queue.length,
    byStatus,
    issueTypes: [...types].sort((a, b) => b[1] - a[1]),
    comments,
  };
}
