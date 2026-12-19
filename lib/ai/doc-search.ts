import "server-only";

// Step 05, "search by meaning": which articles of the open document deal with what the user
// asks. Candidates come from the keyword index (with the model's Armenian rewrite of the
// question) and from the table of contents; the model picks and explains. Every article number
// it returns is checked against the act before it is shown.
import type { Act, StructureNode } from "../data/types";
import { getSearchEngine } from "../search";
import { normAnchor } from "../search/citation";
import { readyTargets } from "./client";
import { loadAct } from "./context";
import { errorSummary, isAbort, llm } from "./llm";
import { articlePlain, findArticle } from "./norms";
import { DOC_PICK_SYSTEM } from "./prompts/ask";
import { rewriteQuestion } from "./rewrite";
import { DocPickSchema, type DocMatch } from "./schema";

const K = 60;
const CANDIDATES = 20;
const TEXT_CHARS = 700;
const MAX_TOC = 2500;

function* articles(nodes: StructureNode[]): Generator<StructureNode> {
  for (const n of nodes) {
    if (n.kind === "article") yield n;
    if (n.children) yield* articles(n.children);
  }
}

function toc(act: Act): string {
  const lines: string[] = [];
  for (const a of articles(act.structure)) {
    if (lines.length >= MAX_TOC) break;
    if (a.status === "repealed") continue;
    lines.push(`${a.number}. ${a.title ?? ""}`.trim());
  }
  return lines.join("\n");
}

/** Articles of this act ranked by the keyword index for the question and its rewrite. */
async function candidates(
  act: Act,
  queries: string[],
): Promise<StructureNode[]> {
  const engine = await getSearchEngine();
  const score = new Map<string, number>();
  for (const q of queries)
    engine
      .rankArticles(q, { actId: act.arlis_id, limit: 30 })
      .forEach((h, rank) =>
        score.set(h.anchor, (score.get(h.anchor) ?? 0) + 1 / (K + rank + 1)),
      );
  const out: StructureNode[] = [];
  for (const [anchor] of [...score.entries()].sort((a, b) => b[1] - a[1])) {
    const m = anchor.match(/^art-([\w.-]+)$/);
    const node = m && findArticle(act.structure, m[1]);
    if (node && node.status !== "repealed") out.push(node);
    if (out.length >= CANDIDATES) break;
  }
  return out;
}

export async function semanticInDocument(
  actId: number,
  question: string,
  signal?: AbortSignal,
): Promise<DocMatch[] | null> {
  const act = await loadAct(actId);
  if (!act) return null;
  const rw = await rewriteQuestion(question, signal);
  const queries = [...(rw?.hy ?? []), ...(rw?.other ?? []), question];
  const found = await candidates(act, queries);
  const user = [
    `<act title="${act.title}">`,
    "<table_of_contents>",
    toc(act),
    "</table_of_contents>",
    "<keyword_matches>",
    ...found.map((a) => {
      const text = articlePlain(a);
      return `<article number="${a.number}" title="${a.title ?? ""}">\n${
        text.length > TEXT_CHARS ? `${text.slice(0, TEXT_CHARS)}…` : text
      }\n</article>`;
    }),
    "</keyword_matches>",
    "</act>",
    "",
    `<request>\n${question}\n</request>`,
  ].join("\n");

  for (const t of readyTargets()) {
    try {
      const res = await llm(t).json({
        system: DOC_PICK_SYSTEM,
        user,
        schema: DocPickSchema,
        effort: "low",
        maxTokens: 4000,
        signal,
      });
      if (!res) continue;
      const seen = new Set<string>();
      const out: DocMatch[] = [];
      for (const m of res.matches) {
        const number = m.article.replace(/^\D+/, "").trim();
        const node = findArticle(act.structure, number);
        if (!node || seen.has(number)) continue;
        seen.add(number);
        out.push({
          article: number,
          anchor: normAnchor(number),
          title: node.title ?? "",
          reason: m.reason.trim(),
        });
        if (out.length >= 5) break;
      }
      return out;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[ai] ${t.label}: doc search failed:`, errorSummary(err));
    }
  }
  return null;
}
