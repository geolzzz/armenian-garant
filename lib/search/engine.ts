// Full-text search over the working set: one document per article (or per paragraph of an act
// without articles, or per annex), plus a small index of act titles. Pure: the caller supplies
// the acts, so it runs in route handlers and in plain Node scripts alike.
import MiniSearch, { type Query, type SearchResult } from "minisearch";
import type { Act, ActSummary, Lang, Part, StructureNode } from "../data/types";
import {
  normalizeActNumber,
  normAnchor,
  parseCitation,
  type Citation,
} from "./citation";
import { isStop, normalizeText, stem, tokenize } from "./normalize";
import synonymsFile from "./synonyms.json";

// ------------------------------------------------------------------ types

export interface SearchFilters {
  type?: string;
  status?: string;
  organ?: string;
  yearFrom?: number;
  yearTo?: number;
  lang?: Lang;
  /** Restrict to one act (by its id). */
  actId?: number;
}

export type MatchMode = "auto" | "all" | "any" | "phrase";

export interface SearchParams extends SearchFilters {
  q: string;
  mode?: MatchMode;
  /** "titles": article titles only. */
  scope?: "all" | "titles";
  /** Language to rank first; by default the script the query is typed in. */
  prefer?: Lang;
  limit?: number;
  /** "laws": constitution, codes and laws; "sub": everything else (subordinate acts). */
  group?: ActGroup;
  /** Search within the results of this earlier query: an article must match both. */
  within?: string;
  /** "date": acts newest first instead of by relevance. */
  sort?: "relevance" | "date";
}

export type ActGroup = "laws" | "sub";
const LAW_TYPES = new Set(["constitution", "code", "law"]);
export const actGroup = (type: string): ActGroup =>
  LAW_TYPES.has(type) ? "laws" : "sub";

export interface Segment {
  t: string;
  hit?: boolean;
}

export interface Hit {
  id: string;
  actId: number;
  anchor: string;
  label: string;
  title: Segment[];
  snippet: Segment[];
  score: number;
  /** Surface forms of the matched words, for highlighting in the page. */
  words: string[];
  order: number;
}

export interface HitGroup {
  act: ActSummary;
  hits: Hit[];
  total: number;
}

export interface Interpretation {
  kind: "norm" | "act" | "acts" | "missing";
  act?: ActSummary;
  article?: string;
  part?: string;
  point?: string;
  /** Title of the article the reference points to. */
  articleTitle?: string;
  href?: string;
  /** For kind "acts": several acts share the number or date. */
  acts?: ActSummary[];
}

export interface SearchResponse {
  q: string;
  citation: Citation;
  interpretation: Interpretation | null;
  acts: ActSummary[];
  groups: HitGroup[];
  totalHits: number;
  /**
   * Matching articles by group of acts, before the group filter (the counters of the page). A hit
   * by requisites ("ГК 15" -> the article itself) counts in its group too (fix-review-01, A4).
   */
  groupCounts: Record<ActGroup, number>;
  /** Group of the act found by requisites, when the query is a reference to an act or a norm. */
  directGroup: ActGroup | null;
  /** "any" when strict matching found too little and the search widened. */
  widened: boolean;
  tookMs: number;
}

export interface Suggestion {
  kind: "norm" | "act" | "article";
  label: string;
  sub?: string;
  href: string;
  lang?: Lang;
}

interface DocMeta {
  actId: number;
  anchor: string;
  label: string;
  title: string;
  text: string;
  order: number;
}

// ------------------------------------------------------------------ helpers

const stemCache = new Map<string, string>();
function stemC(t: string): string {
  let s = stemCache.get(t);
  if (s === undefined) {
    s = isStop(t) ? "" : stem(t);
    stemCache.set(t, s);
  }
  return s;
}

const termsOf = (s: string) => tokenize(s).map(stemC).filter(Boolean);

function partText(p: Part): string {
  const out = [p.text];
  for (const pt of p.points ?? []) {
    out.push(pt.text);
    for (const sp of pt.subpoints ?? []) out.push(sp.text);
  }
  return out.join("\n");
}

function* articles(nodes: StructureNode[]): Generator<StructureNode> {
  for (const n of nodes) {
    if (n.kind === "article") yield n;
    if (n.children) yield* articles(n.children);
  }
}

const yearOf = (a: ActSummary) => {
  const d = a.dates.adopted ?? a.dates.signed ?? a.dates.in_force;
  return d ? Number(d.slice(0, 4)) : null;
};

/** Splits text into plain and highlighted pieces for the words whose stems are wanted. */
export function mark(
  text: string,
  wanted: Set<string>,
  words: Set<string>,
): Segment[] {
  const out: Segment[] = [];
  const re = /[\p{L}\p{N}]+(?:[.\-][\p{N}]+)*/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const st = stemC(normalizeText(m[0]));
    if (st && wanted.has(st)) {
      if (m.index! > last) out.push({ t: text.slice(last, m.index) });
      out.push({ t: m[0], hit: true });
      words.add(m[0]);
      last = m.index! + m[0].length;
    }
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

/** About `size` characters of text around the first match, cut at word boundaries. */
export function snippetOf(
  text: string,
  wanted: Set<string>,
  words: Set<string>,
  size = 240,
): Segment[] {
  const flat = text.replace(/\s+/g, " ").trim();
  const re = /[\p{L}\p{N}]+/gu;
  let at = -1;
  for (const m of flat.matchAll(re)) {
    if (wanted.has(stemC(normalizeText(m[0])))) {
      at = m.index!;
      break;
    }
  }
  let start = at < 0 ? 0 : Math.max(0, at - Math.floor(size / 3));
  if (start > 0) start = flat.indexOf(" ", start) + 1 || start;
  let end = Math.min(flat.length, start + size);
  if (end < flat.length)
    end = flat.lastIndexOf(" ", end) > start ? flat.lastIndexOf(" ", end) : end;
  // Collect all matched surface forms of the article, not only those in the window.
  mark(flat, wanted, words);
  const segs = mark(flat.slice(start, end), wanted, new Set());
  if (start > 0) segs.unshift({ t: "… " });
  if (end < flat.length) segs.push({ t: " …" });
  return segs;
}

/** Language of the query by the script most of its letters are in. */
export function queryLang(q: string): Lang {
  const hy = (q.match(/[\u0531-\u058F]/g) ?? []).length;
  const ru = (q.match(/[\u0400-\u04FF]/g) ?? []).length;
  const en = (q.match(/[a-z]/gi) ?? []).length;
  return hy >= ru && hy >= en ? "hy" : ru >= en ? "ru" : "en";
}

// ------------------------------------------------------------------ synonyms

type Slot = string[][]; // alternatives, each a sequence of stems

const SYN_GROUPS: string[][][] = (synonymsFile.groups as string[][]).map((g) =>
  g.map((p) => termsOf(p)),
);

/** Splits a query into concept slots; a slot covered by a synonym phrase gets all its alternatives. */
export function slotsOf(queryTerms: string[]): Slot[] {
  const slots: Slot[] = [];
  let i = 0;
  while (i < queryTerms.length) {
    let best: { len: number; group: string[][] } | null = null;
    for (const group of SYN_GROUPS) {
      for (const phrase of group) {
        if (!phrase.length || phrase.length <= (best?.len ?? 0)) continue;
        if (phrase.every((t, k) => queryTerms[i + k] === t))
          best = { len: phrase.length, group };
      }
    }
    if (best) {
      // The words actually typed go first: synonyms count for less (see buildQuery).
      const typed = queryTerms.slice(i, i + best.len).join(" ");
      const alts = best.group.filter((p) => p.length);
      alts.sort(
        (a, b) => Number(b.join(" ") === typed) - Number(a.join(" ") === typed),
      );
      slots.push(alts);
      i += best.len;
    } else {
      slots.push([[queryTerms[i]]]);
      i++;
    }
  }
  return slots;
}

// ------------------------------------------------------------------ engine

export class SearchEngine {
  private articlesIx: MiniSearch;
  private actsIx: MiniSearch;
  private meta = new Map<string, DocMeta>();
  private acts = new Map<number, ActSummary>();
  /** hy act id -> titles in every language present. */
  private titles = new Map<number, Partial<Record<Lang, string>>>();

  constructor(all: { summary: ActSummary; act: Act }[]) {
    const processTerm = (t: string) => stemC(t) || null;
    const tokenizeFn = (s: string) => tokenize(s);

    this.articlesIx = new MiniSearch({
      fields: ["title", "text", "actTitle"],
      storeFields: ["actId", "lang", "type", "status", "organ", "year"],
      tokenize: tokenizeFn,
      processTerm,
    });
    this.actsIx = new MiniSearch({
      fields: ["titles", "number"],
      storeFields: ["id"],
      tokenize: tokenizeFn,
      processTerm,
    });

    for (const { summary } of all) {
      this.acts.set(summary.arlis_id, summary);
      const t = this.titles.get(summary.original_id) ?? {};
      t[summary.lang] ??= summary.title;
      this.titles.set(summary.original_id, t);
    }

    const docs: Record<string, unknown>[] = [];
    for (const { summary, act } of all) {
      const common = {
        actId: act.arlis_id,
        lang: act.lang,
        type: act.type,
        status: act.status,
        organ: summary.organ ?? null,
        year: yearOf(summary),
        actTitle: act.title,
      };
      let order = 0;
      const add = (
        anchor: string,
        label: string,
        title: string,
        text: string,
      ) => {
        const id = `${act.arlis_id}:${anchor}`;
        if (this.meta.has(id)) return;
        this.meta.set(id, {
          actId: act.arlis_id,
          anchor,
          label,
          title,
          text,
          order: order++,
        });
        docs.push({ id, title, text, ...common });
      };
      for (const a of articles(act.structure)) {
        const text = [
          ...(a.intro ?? []),
          ...(a.parts ?? []).map(partText),
        ].join("\n");
        add(normAnchor(a.number), a.number, a.title, text);
      }
      act.parts.forEach((p, i) =>
        add(`body-p${p.number || i + 1}`, "", "", partText(p)),
      );
      act.annexes.forEach((x, i) => add(`annex-${i + 1}`, "", x.title, x.text));
    }
    this.articlesIx.addAll(docs);

    // Acts index: one entry per Armenian act with the titles of all its language versions.
    const actDocs = [...this.acts.values()]
      .filter((a) => a.lang === "hy")
      .map((a) => ({
        id: a.arlis_id,
        titles: Object.values(
          this.titles.get(a.arlis_id) ?? { hy: a.title },
        ).join(" \n "),
        number: a.number,
      }));
    this.actsIx.addAll(actDocs);
  }

  /** Base acts of the working set (base_id, or the id of an act without editions). */
  baseIds(): number[] {
    return [...new Set([...this.acts.values()].map((a) => a.base_id ?? a.arlis_id))];
  }

  get size() {
    return { documents: this.meta.size, acts: this.acts.size };
  }

  summary(id: number) {
    return this.acts.get(id);
  }

  private hyActs() {
    return [...this.acts.values()].filter((a) => a.lang === "hy");
  }

  /** The act a citation refers to, if any. */
  private resolveAct(c: Citation): { act?: ActSummary; acts?: ActSummary[] } {
    const hy = this.hyActs();
    if (c.codeBase) {
      const act = hy.find((a) => a.base_id === c.codeBase);
      if (act) return { act };
    }
    if (c.actNumber) {
      const want = c.actNumber.value;
      const exact = hy.filter((a) => normalizeActNumber(a.number) === want);
      const loose = c.actNumber.strict
        ? exact
        : hy.filter((a) => {
            const n = normalizeActNumber(a.number);
            return n === want || n === `${want}-Ն`;
          });
      const list = exact.length ? exact : loose;
      if (list.length === 1) return { act: list[0] };
      if (list.length > 1) return { acts: list };
    }
    if (c.article && c.rest) {
      // «статья 15 закона о банкротстве»: the words name the act.
      const found = this.actsIx.search(c.rest, {
        prefix: true,
        fuzzy: 0.1,
        combineWith: "AND",
      });
      if (
        found.length &&
        (found.length === 1 || found[0].score > found[1].score * 1.3)
      ) {
        const act = this.acts.get(found[0].id as number);
        if (act) return { act };
      }
    }
    return {};
  }

  private interpret(c: Citation): {
    interp: Interpretation | null;
    restIsName: boolean;
  } {
    const { act, acts } = this.resolveAct(c);
    if (acts) return { interp: { kind: "acts", acts }, restIsName: false };
    if (c.date && !act) {
      const same = this.hyActs().filter(
        (a) => a.dates.adopted === c.date || a.dates.signed === c.date,
      );
      if (same.length)
        return { interp: { kind: "acts", acts: same }, restIsName: false };
    }
    if (!act) return { interp: null, restIsName: false };
    const restIsName = !c.codeBase && !c.actNumber && !!c.article;
    if (!c.article)
      return {
        interp: { kind: "act", act, href: `/acts/${act.arlis_id}` },
        restIsName,
      };

    const art = this.meta.get(`${act.arlis_id}:${normAnchor(c.article)}`);
    if (!art)
      return {
        interp: { kind: "missing", act, article: c.article },
        restIsName,
      };
    // Keep only the part / point that exist, so the link always lands on real text.
    const fullAnchor = normAnchor(c.article, c.part, c.point);
    return {
      interp: {
        kind: "norm",
        act,
        article: c.article,
        part: c.part,
        point: c.point,
        articleTitle: art.title,
        href: `/acts/${act.arlis_id}#${fullAnchor}`,
      },
      restIsName,
    };
  }

  private filterFn(f: SearchFilters) {
    return (r: SearchResult) =>
      (!f.actId || r.actId === f.actId) &&
      (!f.lang || r.lang === f.lang) &&
      (!f.type || r.type === f.type) &&
      (!f.status || r.status === f.status) &&
      (!f.organ || r.organ === f.organ) &&
      (!f.yearFrom || (r.year !== null && r.year >= f.yearFrom)) &&
      (!f.yearTo || (r.year !== null && r.year <= f.yearTo));
  }

  /** MiniSearch query for the words, with synonym alternatives per concept. */
  private buildQuery(
    words: string,
    combine: "AND" | "OR",
  ): { query: Query; wanted: Set<string> } {
    const qTerms = termsOf(words);
    const slots = slotsOf(qTerms);
    const wanted = new Set<string>();
    const slotQueries: Query[] = slots.map((alts) => {
      alts.flat().forEach((t) => wanted.add(t));
      // A synonym phrase of three words must not outweigh the one word typed: each
      // alternative weighs as one term, and synonyms weigh less than the typed words.
      const altQueries: Query[] = alts.map((seq, k) => {
        const w = (k === 0 ? 1 : 0.55) / seq.length;
        return {
          queries: seq,
          combineWith: "AND",
          boost: { title: 3 * w, text: w, actTitle: 0.4 * w },
        };
      });
      return altQueries.length === 1
        ? altQueries[0]
        : { queries: altQueries, combineWith: "OR" };
    });
    return { query: { queries: slotQueries, combineWith: combine }, wanted };
  }

  private runText(words: string, p: SearchParams) {
    const mode = p.mode ?? "auto";
    const fields =
      p.scope === "titles" ? ["title"] : ["title", "text", "actTitle"];
    const prefer = p.prefer ?? queryLang(words);
    const opts = {
      fields,
      boost: { title: 3, text: 1, actTitle: 0.4 },
      fuzzy: (term: string) => (term.length > 5 ? 0.15 : false),
      prefix: (term: string, i: number, all: string[]) =>
        i === all.length - 1 && term.length >= 4,
      filter: this.filterFn(p),
      boostDocument: (
        _id: unknown,
        _t: string,
        stored?: Record<string, unknown>,
      ) =>
        (stored?.status === "active" ? 1.15 : 1) *
        (stored?.type === "code" || stored?.type === "constitution" ? 1.1 : 1) *
        (stored?.lang === prefer ? 1.6 : stored?.lang === "hy" ? 1.05 : 1),
    };
    const run = (combine: "AND" | "OR") => {
      const { query, wanted } = this.buildQuery(words, combine);
      return { results: this.articlesIx.search(query, opts as never), wanted };
    };
    let { results, wanted } = run(mode === "any" ? "OR" : "AND");
    let widened = false;
    if (mode === "auto" && results.length < 5) {
      const wide = run("OR");
      if (wide.results.length > results.length) {
        results = wide.results;
        wanted = wide.wanted;
        widened = true;
      }
    }
    if (mode === "phrase") {
      const phrase = normalizeText(words)
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
      results = results.filter((r) => {
        const m = this.meta.get(r.id as string)!;
        return normalizeText(`${m.title} ${m.text}`)
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .includes(phrase);
      });
    }
    return { results: this.rerankByTitle(results), wanted, widened };
  }

  /**
   * An article whose title says just what was asked ("Общий срок исковой давности") beats a long
   * article that repeats the words in its text: boost by the share of the title the query covers.
   */
  private rerankByTitle(results: SearchResult[]): SearchResult[] {
    for (const r of results) {
      const m = this.meta.get(r.id as string);
      if (!m?.title) continue;
      const titleWords = tokenize(m.title).filter((w) => !isStop(w)).length;
      if (!titleWords) continue;
      const inTitle = Object.values(r.match).filter((f) =>
        f.includes("title"),
      ).length;
      r.score *= 1 + 0.8 * Math.min(1, inTitle / titleWords);
    }
    return results.sort((a, b) => b.score - a.score);
  }

  private toHit(r: SearchResult, wanted: Set<string>): Hit {
    const m = this.meta.get(r.id as string)!;
    const words = new Set<string>();
    const title = mark(m.title, wanted, words);
    const snippet = snippetOf(m.text, wanted, words);
    return {
      id: r.id as string,
      actId: m.actId,
      anchor: m.anchor,
      label: m.label,
      title,
      snippet,
      score: r.score,
      words: [...words],
      order: m.order,
    };
  }

  search(p: SearchParams): SearchResponse {
    const t0 = performance.now();
    const q = p.q.trim().slice(0, 300);
    const citation = parseCitation(q);
    const { interp, restIsName } = this.interpret(citation);

    // Words to look for in texts: what is left after the reference, unless those words named the act.
    let words = q;
    if (
      citation.codeBase ||
      citation.actNumber ||
      citation.article ||
      citation.date
    )
      words = restIsName ? "" : citation.rest;
    const scopeAct =
      interp?.kind === "act" || interp?.kind === "norm"
        ? interp.act!.arlis_id
        : undefined;

    let groups: HitGroup[] = [];
    let totalHits = 0;
    let widened = false;
    const groupCounts: Record<ActGroup, number> = { laws: 0, sub: 0 };
    if (words && !(interp?.kind === "norm" && !citation.rest)) {
      const r = this.runText(words, {
        ...p,
        actId: p.actId ?? (interp?.kind === "act" ? scopeAct : undefined),
      });
      widened = r.widened;
      if (p.within?.trim()) {
        const keep = new Set(
          this.runText(p.within, {
            ...p,
            q: p.within,
            within: undefined,
          }).results.map((x) => x.id),
        );
        r.results = r.results.filter((x) => keep.has(x.id));
      }
      for (const res of r.results)
        groupCounts[actGroup(this.acts.get(res.actId as number)?.type ?? "")]++;
      if (p.group)
        r.results = r.results.filter(
          (x) =>
            actGroup(this.acts.get(x.actId as number)?.type ?? "") === p.group,
        );
      totalHits = r.results.length;
      const byAct = new Map<number, SearchResult[]>();
      for (const res of r.results) {
        const list = byAct.get(res.actId as number) ?? [];
        list.push(res);
        byAct.set(res.actId as number, list);
      }
      const entries = [...byAct.entries()];
      if (p.sort === "date") {
        const day = (id: number) => {
          const a = this.acts.get(id);
          return a?.edition_valid?.from ?? a?.dates.adopted ?? "";
        };
        entries.sort((a, b) => day(b[0]).localeCompare(day(a[0])));
      }
      groups = entries.slice(0, p.limit ?? 30).map(([actId, list]) => ({
        act: this.acts.get(actId)!,
        total: list.length,
        hits: list.slice(0, 5).map((res) => this.toHit(res, r.wanted)),
      }));
    }

    // The act or article found by requisites is a result of its own group: the counters and the
    // number of results include it, so "All" is the sum of the kinds and a filter shows as many as
    // its counter (A4).
    let directGroup: ActGroup | null = null;
    if ((interp?.kind === "norm" || interp?.kind === "act") && interp.act) {
      directGroup = actGroup(interp.act.type);
      groupCounts[directGroup]++;
      if (!p.group || p.group === directGroup) totalHits++;
    }

    // Acts whose title matches the words (or the whole query when nothing else matched).
    const titleQuery = words || (interp ? "" : q);
    const acts = titleQuery
      ? this.actsIx
          .search(titleQuery, {
            prefix: true,
            fuzzy: 0.15,
            combineWith: "AND",
            boost: { titles: 2 },
          })
          .map((r) => this.acts.get(r.id as number)!)
          .filter(
            (a) =>
              a &&
              (!p.type || a.type === p.type) &&
              (!p.status || a.status === p.status),
          )
          .slice(0, 6)
      : [];

    return {
      q,
      citation,
      interpretation: interp,
      acts,
      groups,
      totalHits,
      groupCounts,
      directGroup,
      widened,
      tookMs: Math.round(performance.now() - t0),
    };
  }

  /**
   * Articles ranked for a set of keywords, one entry per article: the retrieval step of the AI
   * assistant (lib/ai). Any of the words may match; BM25 and the boosts above rank them.
   */
  rankArticles(
    q: string,
    p: SearchFilters & { prefer?: Lang; limit?: number; mode?: MatchMode } = {},
  ): { actId: number; anchor: string; score: number }[] {
    const words = q.trim().slice(0, 300);
    if (!words) return [];
    const r = this.runText(words, { ...p, q: words, mode: p.mode ?? "any" });
    return r.results.slice(0, p.limit ?? 20).map((res) => {
      const m = this.meta.get(res.id as string)!;
      return { actId: m.actId, anchor: m.anchor, score: res.score };
    });
  }

  /** Like rankArticles, with the display form of each hit (title, snippet, highlighted words). */
  rankHits(
    q: string,
    p: SearchFilters & { prefer?: Lang; limit?: number; mode?: MatchMode } = {},
  ): Hit[] {
    const words = q.trim().slice(0, 300);
    if (!words) return [];
    const r = this.runText(words, { ...p, q: words, mode: p.mode ?? "any" });
    return r.results
      .slice(0, p.limit ?? 20)
      .map((res) => this.toHit(res, r.wanted));
  }

  /** Autocomplete. `direct` is set when the whole query is a reference: Enter opens it at once. */
  suggest(q: string, locale: Lang): { items: Suggestion[]; direct?: string } {
    const query = q.trim();
    if (query.length < 2) return { items: [] };
    const citation = parseCitation(query);
    const out: Suggestion[] = [];
    const titleIn = (a: ActSummary) =>
      this.titles.get(a.arlis_id)?.[locale] ?? a.title;
    const { interp } = this.interpret(citation);
    const direct =
      (interp?.kind === "norm" || interp?.kind === "act") &&
      (!citation.rest || (!citation.codeBase && !citation.actNumber))
        ? interp.href
        : undefined;
    if (interp?.kind === "norm" && interp.act) {
      out.push({
        kind: "norm",
        label: titleIn(interp.act),
        sub: [interp.article, interp.articleTitle].join(". "),
        href: interp.href!,
        lang: interp.act.lang,
      });
    } else if (interp?.kind === "act" && interp.act) {
      out.push({
        kind: "act",
        label: titleIn(interp.act),
        sub: interp.act.number,
        href: interp.href!,
      });
    } else if (interp?.kind === "acts") {
      for (const a of interp.acts!.slice(0, 4))
        out.push({
          kind: "act",
          label: titleIn(a),
          sub: a.number,
          href: `/acts/${a.arlis_id}`,
        });
    }
    const seen = new Set(out.map((s) => s.href));
    for (const r of this.actsIx
      .search(query, { prefix: true, fuzzy: 0.15, combineWith: "AND" })
      .slice(0, 4)) {
      const a = this.acts.get(r.id as number)!;
      const href = `/acts/${a.arlis_id}`;
      if (seen.has(href)) continue;
      seen.add(href);
      out.push({ kind: "act", label: titleIn(a), sub: a.number, href });
    }
    const arts = this.articlesIx.search(query, {
      fields: ["title"],
      prefix: (t: string, i: number, all: string[]) => i === all.length - 1,
      fuzzy: 0.1,
      combineWith: "AND",
      filter: (r) => r.lang === "hy" || r.lang === locale,
    });
    for (const r of arts.slice(0, 5)) {
      const m = this.meta.get(r.id as string)!;
      if (!m.label) continue;
      const a = this.acts.get(m.actId)!;
      out.push({
        kind: "article",
        label: `${m.label}. ${m.title}`,
        sub: titleIn(a),
        href: `/acts/${a.arlis_id}#${m.anchor}`,
        lang: a.lang,
      });
    }
    return { items: out.slice(0, 9), direct };
  }

  /** Search inside one act; hits in document order. */
  /** Titles of an act in every language present, keyed by the original act's id. */
  titlesOf(a: ActSummary): Partial<Record<Lang, string>> {
    return this.titles.get(a.original_id) ?? { [a.lang]: a.title };
  }

  inDocument(actId: number, q: string, scope: "all" | "titles" = "all") {
    const phrase = /^\s*["«].+["»]\s*$/.test(q);
    const words = q.replace(/["«»]/g, " ").trim();
    if (!words) return { hits: [] as Hit[], widened: false };
    const r = this.runText(words, {
      q: words,
      actId,
      scope,
      mode: phrase ? "phrase" : "auto",
    });
    const hits = r.results
      .map((res) => this.toHit(res, r.wanted))
      .sort((a, b) => a.order - b.order);
    return { hits, widened: r.widened };
  }
}
