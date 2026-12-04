import "server-only";

// Step 04, "a question in plain words": the model rewrites the question into Armenian keyword
// queries, the full-text index runs each of them, and the rankings are fused. The model only
// picks words: the articles shown are what the index found, with their real text.
import type { ActSummary, Lang } from "../data/types";
import { getSearchEngine } from "../search";
import type { Hit } from "../search/engine";
import { rewriteQuestion } from "./rewrite";

export interface AiSearchHit extends Hit {
  act: Pick<ActSummary, "arlis_id" | "title" | "number" | "lang"> & {
    /** The act's title in each language that has a translation. */
    titles: Partial<Record<Lang, string>>;
  };
}

export interface AiSearchResult {
  /** Queries the model wrote (Armenian first). */
  queries: string[];
  /** Codes the model thinks the question belongs to, by Armenian title. */
  codes: string[];
  /** Related queries for the "similar queries" chips. */
  related: string[];
  hits: AiSearchHit[];
}

const K = 60;
const PER_QUERY = 20;

export async function aiSearch(
  question: string,
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<AiSearchResult | null> {
  const rw = await rewriteQuestion(question, opts.signal);
  if (!rw) return null;
  const engine = await getSearchEngine();
  const queries = [...new Set([...rw.hy, ...rw.other].map((x) => x.trim()))]
    .filter(Boolean)
    .slice(0, 8);
  const codes = rw.codes.map((c) => c.toUpperCase());
  const inCodes = (a: ActSummary) =>
    codes.some((c) => a.title.toUpperCase().includes(c));

  // Reciprocal rank fusion over the queries; acts the model named weigh double.
  const score = new Map<string, number>();
  const hits = new Map<string, Hit>();
  for (const q of queries) {
    const prefer: Lang = /[Ա-֏]/.test(q) ? "hy" : "ru";
    const list = engine.rankHits(q, {
      prefer,
      lang: "hy",
      status: "active",
      limit: PER_QUERY,
    });
    list.forEach((h, rank) => {
      const act = engine.summary(h.actId);
      const w = act && inCodes(act) ? 2 : 1;
      score.set(h.id, (score.get(h.id) ?? 0) + w / (K + rank + 1));
      if (!hits.has(h.id)) hits.set(h.id, h);
    });
  }
  const top = [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, opts.limit ?? 8)
    .map(([id]) => hits.get(id)!);
  return {
    queries,
    codes: rw.codes,
    related: [...new Set(rw.related.map((x) => x.trim()))]
      .filter((x) => x && x.toLowerCase() !== question.trim().toLowerCase())
      .slice(0, 8),
    hits: top.flatMap((h) => {
      const a = engine.summary(h.actId);
      return a
        ? [
            {
              ...h,
              act: {
                arlis_id: a.arlis_id,
                title: a.title,
                number: a.number,
                lang: a.lang,
                titles: engine.titlesOf(a),
              },
            },
          ]
        : [];
    }),
  };
}
