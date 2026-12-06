import "server-only";

// Where an article is cited: every paragraph of every act in the working set is run through the
// same recognizer that builds the links in the text (find.ts + resolve.ts), and each link that
// lands on an article of a working-set act is recorded under that act's base id and article.
// Built once per process (a few seconds for the prototype's ~140 acts), warmed up at start.
import { workingSet as dataSource, getRefIndex } from "../data";
import type { Act, Lang, Part, StructureNode } from "../data/types";
import { buildXrefContext, collectAnchors, workingSetOf } from "./context";
import { linkRefs } from "./resolve";

export interface Mention {
  /** The citing act and the article (or body paragraph) the reference stands in. */
  actId: number;
  lang: Lang;
  title: string;
  number: string;
  article: string | null;
  /** Anchor of the cited norm in the target act (art-15, art-15-p2). */
  anchor: string;
}

export interface BacklinkIndex {
  /** "base:article" -> mentions, every language. */
  byArticle: Map<string, Mention[]>;
  /** Acts of the working set -> their base act id. */
  baseOf: Map<number, number>;
  /** Acts of the working set -> anchors of their articles, parts and points. */
  anchorsOf: Map<number, Set<string>>;
}

const g = globalThis as { __backlinks?: Promise<BacklinkIndex> };

function* paragraphs(
  nodes: StructureNode[],
): Generator<{ text: string; article: string }> {
  for (const n of nodes) {
    if (n.kind === "article") {
      for (const x of n.intro ?? []) yield { text: x, article: n.number };
      for (const p of n.parts ?? []) yield* partTexts(p, n.number);
    }
    yield* paragraphs(n.children ?? []);
  }
}

function* partTexts(p: Part, article: string) {
  yield { text: p.text, article };
  for (const pt of p.points ?? []) {
    yield { text: pt.text, article };
    for (const sp of pt.subpoints ?? []) yield { text: sp.text, article };
  }
}

async function build(): Promise<BacklinkIndex> {
  const t0 = Date.now();
  const lists = (
    await Promise.all(
      (["hy", "ru", "en"] as Lang[]).map((lang) =>
        dataSource.getActList({ lang, limit: 100_000 }),
      ),
    )
  ).map((r) => r.items);
  const refIndex = await getRefIndex();
  const workingSet = workingSetOf(lists);
  const baseOf = new Map<number, number>();
  for (const [base, byLang] of workingSet)
    for (const id of Object.values(byLang)) baseOf.set(id!, base);

  const byArticle = new Map<string, Mention[]>();
  const anchorsOf = new Map<number, Set<string>>();
  const seen = new Set<string>();
  let links = 0;
  for (const item of lists.flat()) {
    const act: Act | null = await dataSource.getAct(item.arlis_id);
    if (!act) continue;
    const anchors = new Set<string>();
    collectAnchors(act.structure, anchors);
    anchorsOf.set(act.arlis_id, anchors);
    const original =
      act.lang !== "hy" && !act.editions.length
        ? await dataSource.getAct(act.original_id)
        : null;
    const ctx = buildXrefContext(
      act,
      { lists, refIndex, original },
      workingSet,
    );
    const record = (href: string, article: string | null) => {
      // "#art-15-p2" (this act) or "/acts/233594#art-15-p2" (another act of the working set).
      const m = href.match(/^(?:\/acts\/(\d+))?#(art-([\d.]+)(?:-p[\d.]+)?)/);
      if (!m) return;
      const target = m[1] ? Number(m[1]) : act.arlis_id;
      const base = baseOf.get(target);
      if (base === undefined) return;
      const anchor = m[2].replace(/-pt.*$/, "");
      const key = `${base}:${m[3]}`;
      // One mention per citing article and cited norm.
      const dedupe = `${key}|${act.arlis_id}|${article}|${anchor}`;
      if (seen.has(dedupe)) return;
      seen.add(dedupe);
      const list = byArticle.get(key) ?? [];
      list.push({
        actId: act.arlis_id,
        lang: act.lang,
        title: act.title,
        number: act.number,
        article,
        anchor,
      });
      byArticle.set(key, list);
      links++;
    };
    for (const { text, article } of paragraphs(act.structure))
      for (const l of linkRefs(text, ctx, article))
        if (l.kind !== "external") record(l.href, article);
    for (const p of act.parts)
      for (const { text } of partTexts(p, ""))
        for (const l of linkRefs(text, ctx))
          if (l.kind !== "external") record(l.href, null);
  }
  console.log(
    `[backlinks] ready: ${links} references to ${byArticle.size} articles, ${Date.now() - t0} ms`,
  );
  return { byArticle, baseOf, anchorsOf };
}

export function getBacklinks(): Promise<BacklinkIndex> {
  g.__backlinks ??= build().catch((err) => {
    g.__backlinks = undefined;
    throw err;
  });
  return g.__backlinks;
}

/**
 * Mentions of one article of an act. A citing document is shown once: in the reader's language
 * when it has a translation there, otherwise in the language it exists in.
 */
export async function mentionsOf(
  actId: number,
  article: string,
  lang: Lang,
): Promise<{ inThisAct: Mention[]; inOtherActs: Mention[] }> {
  const idx = await getBacklinks();
  const base = idx.baseOf.get(actId);
  if (base === undefined) return { inThisAct: [], inOtherActs: [] };
  const all = idx.byArticle.get(`${base}:${article}`) ?? [];
  const docs = new Map<number, Mention[]>();
  for (const m of all) {
    const b = idx.baseOf.get(m.actId)!;
    docs.set(b, [...(docs.get(b) ?? []), m]);
  }
  const inThisAct: Mention[] = [];
  const inOtherActs: Mention[] = [];
  for (const [b, list] of docs) {
    const langs = new Set(list.map((m) => m.lang));
    const pick = langs.has(lang) ? lang : langs.has("hy") ? "hy" : list[0].lang;
    // One entry per citing article, whichever parts of the cited article it names.
    const once = new Set<string>();
    const chosen = list.filter((m) => {
      const k = `${m.actId}:${m.article}`;
      if (m.lang !== pick || once.has(k)) return false;
      once.add(k);
      return true;
    });
    if (b === base)
      inThisAct.push(...chosen.filter((m) => !(m.article === article)));
    else inOtherActs.push(...chosen);
  }
  const byArticle = (a: Mention, z: Mention) =>
    (parseFloat(a.article ?? "0") || 0) - (parseFloat(z.article ?? "0") || 0);
  inThisAct.sort(byArticle);
  inOtherActs.sort((a, z) => a.title.localeCompare(z.title) || byArticle(a, z));
  return { inThisAct, inOtherActs };
}

const countCache = new Map<number, Map<string, number>>();

/**
 * How many articles cite each article of an act (citing documents counted once, whatever their
 * language; an article does not count references to itself). For the counters under titles.
 */
export async function citationCounts(
  actId: number,
): Promise<Map<string, number>> {
  const idx = await getBacklinks();
  const base = idx.baseOf.get(actId);
  if (base === undefined) return new Map();
  const hit = countCache.get(base);
  if (hit) return hit;
  const out = new Map<string, number>();
  const prefix = `${base}:`;
  for (const [key, list] of idx.byArticle) {
    if (!key.startsWith(prefix)) continue;
    const article = key.slice(prefix.length);
    const citing = new Set<string>();
    for (const m of list) {
      const b = idx.baseOf.get(m.actId);
      if (b === base && m.article === article) continue;
      citing.add(`${b}:${m.article ?? m.actId}`);
    }
    if (citing.size) out.set(article, citing.size);
  }
  countCache.set(base, out);
  return out;
}
