import "server-only";

// Retrieval for the AI lawyer: the question's keyword queries run through the search index of
// step 04, results are merged (reciprocal rank fusion), mapped to the Armenian original of each
// article, and limited to acts in force. The model then reads these articles and nothing else.
import { dataSource, workingSet } from "../data";
import type { Act, Lang, StructureNode } from "../data/types";
import { getSearchEngine } from "../search";
import { pgRankArticles } from "../search/pg";
import { parseCitation } from "../search/citation";
import { articleForModel, articlePlain, findArticle, inForce } from "./norms";

export interface Source {
  /** Address of the article in the Armenian original, e.g. 233594:art332. */
  address: string;
  act: Act;
  article: StructureNode;
  translation?: { act: Act; article: StructureNode };
}

const RRF_K = 60;
const PER_QUERY = 15;
const ARTICLE_CHARS = 8000;
const TRANSLATION_CHARS = 5000;

const g = globalThis as { __acts?: Map<number, Promise<Act | null>> };
// With the whole base any act can be read: keep the most recently used ones only.
const ACTS_KEPT = 300;
// Articles of the rest of the base weigh a little less than the working set's main codes and laws.
const BASE_WEIGHT = 0.8;
// The working set also matches Russian and English queries (it has translations), the rest of the
// base only Armenian ones, so on fused scores the working set fills every slot. A share of the
// sources is kept for the best articles from the rest of the base.
const BASE_SLOTS = 0.3;

/** Acts read once per process (a code is several megabytes of JSON). */
export function loadAct(id: number): Promise<Act | null> {
  g.__acts ??= new Map();
  const cache = g.__acts;
  let p = cache.get(id);
  if (p) {
    cache.delete(id); // re-inserted below: the Map keeps insertion order, newest last
  } else {
    p = dataSource.getAct(id);
    if (cache.size >= ACTS_KEPT) cache.delete(cache.keys().next().value!);
  }
  cache.set(id, p);
  return p;
}

export async function retrieve(
  queries: string[],
  question: string,
  opts: {
    lang: Lang;
    limit: number;
    today: string;
    scope?: number[];
    focus?: string;
    /** Base ids of acts to rank higher (a mode of the AI lawyer, e.g. taxes). */
    prefer?: number[];
  },
): Promise<Source[]> {
  const engine = await getSearchEngine();
  const score = new Map<string, number>();
  const preferred = new Set(opts.prefer ?? []);
  const add = (actId: number, anchor: string, rank: number, weight = 1) => {
    const summary = engine.summary(actId);
    if (!summary) return;
    if (preferred.has(summary.base_id ?? summary.arlis_id)) weight *= 2;
    const hyId = summary.lang === "hy" ? summary.arlis_id : summary.original_id;
    const art = anchor.match(/^art-([\d.]+)/)?.[1];
    if (!art) return;
    const key = `${hyId}:art${art}`;
    score.set(key, (score.get(key) ?? 0) + weight / (RRF_K + rank));
  };

  const baseScore = new Map<string, number>();
  const scopes = opts.scope?.length ? opts.scope : [undefined];
  for (const q of queries)
    for (const actId of scopes)
      engine
        .rankArticles(q, { prefer: "hy", limit: PER_QUERY, actId })
        .forEach((h, i) => add(h.actId, h.anchor, i));

  // The rest of the ARLIS base (DATA_SOURCE=pg, step 15): the same queries in PostgreSQL, for
  // current acts outside the working set (or the scope's acts that are outside it).
  if (process.env.DATA_SOURCE === "pg") {
    const outside = (opts.scope ?? []).filter((id) => !engine.summary(id));
    if (!opts.scope?.length || outside.length) {
      const lists = await Promise.all(
        queries.map((q) =>
          pgRankArticles(q, {
            limit: PER_QUERY,
            excludeBases: engine.baseIds(),
            actIds: outside.length ? outside : undefined,
          }).catch((err) => {
            console.error("[ask] base retrieval:", err instanceof Error ? err.message : err);
            return [];
          }),
        ),
      );
      for (const list of lists)
        list.forEach((h, i) => {
          const w = BASE_WEIGHT * (preferred.has(h.baseId) ? 2 : 1);
          const key = `${h.actId}:art${h.article}`;
          score.set(key, (score.get(key) ?? 0) + w / (RRF_K + i));
          baseScore.set(key, (baseScore.get(key) ?? 0) + w / (RRF_K + i));
        });
    }
  }

  // A mode's main acts are also searched on their own, so their articles always take part.
  if (preferred.size) {
    const list = await workingSet.getActList({ lang: "hy", limit: 100_000 });
    const ids = list.items
      .filter((a) => preferred.has(a.base_id ?? a.arlis_id))
      .map((a) => a.arlis_id);
    for (const q of queries)
      for (const actId of ids)
        engine
          .rankArticles(q, { prefer: "hy", limit: 5, actId })
          .forEach((h, i) => add(h.actId, h.anchor, i));
  }

  // An article named in the question itself ("ст. 332 ГК") goes first.
  const cit = parseCitation(question);
  if (cit.article && cit.codeBase) {
    const lists = await Promise.all(
      (["hy"] as Lang[]).map((lang) =>
        workingSet.getActList({ lang, limit: 100_000 }),
      ),
    );
    const hy = lists[0].items.find(
      (a) => (a.base_id ?? a.arlis_id) === cit.codeBase,
    );
    if (hy) add(hy.arlis_id, `art-${cit.article}`, 0, 10);
  }

  if (opts.focus) {
    const [id, art] = opts.focus.split(":art");
    add(Number(id), `art-${art}`, 0, 20);
  }

  const byScore = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  let ranked = byScore(score);
  if (baseScore.size) {
    const keep = Math.round(opts.limit * BASE_SLOTS);
    const head = ranked.slice(0, opts.limit - keep);
    const extra = byScore(baseScore).filter((k) => !head.includes(k)).slice(0, keep);
    ranked = [...new Set([...head, ...extra, ...ranked])];
  }
  const out: Source[] = [];
  for (const address of ranked) {
    if (out.length >= opts.limit) break;
    const [idPart, artPart] = address.split(":art");
    const act = await loadAct(Number(idPart));
    if (!act || !inForce(act, opts.today)) continue;
    const article = findArticle(act.structure, artPart);
    if (!article || article.status === "repealed" || !article.parts?.length)
      continue;
    const trId = opts.lang !== "hy" ? act.translations?.[opts.lang] : null;
    const trAct = trId ? await loadAct(trId) : null;
    const trArticle = trAct ? findArticle(trAct.structure, artPart) : undefined;
    out.push({
      address,
      act,
      article,
      translation:
        trAct && trArticle ? { act: trAct, article: trArticle } : undefined,
    });
  }
  return out;
}

const attr = (s: string) => s.replace(/[<>"&]/g, " ");

/** The sources block of the prompt. */
export function sourcesForModel(sources: Source[]): string {
  const body = sources
    .map((s) => {
      const head = `<source act="${attr(s.act.title)}" number="${attr(s.act.number)}" article="${attr(s.article.number)}" title="${attr(s.article.title ?? "")}">`;
      let text = articleForModel(s.act, s.article);
      if (text.length > ARTICLE_CHARS)
        text = `${text.slice(0, ARTICLE_CHARS)} […]`;
      let tr = "";
      if (s.translation) {
        let t = articlePlain(s.translation.article);
        if (t.length > TRANSLATION_CHARS)
          t = `${t.slice(0, TRANSLATION_CHARS)} […]`;
        tr = `\n<translation lang="${s.translation.act.lang}" note="unofficial aid for understanding; never quote it">\n${t}\n</translation>`;
      }
      return `${head}\n${text}${tr}\n</source>`;
    })
    .join("\n");
  return `<sources>\n${body}\n</sources>`;
}
