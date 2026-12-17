import "server-only";

import { readRuntimeDir, readRuntimeFile } from "./runtime-fs";
import { applyRfEdits } from "../compare/edits";
import path from "node:path";
import { addressWithin, formatAddress, parseAddress } from "./address";
import { decodeEdition, sortEditions, type EditionStoreFile } from "./edition-decode";
import type {
  TitleIndex,
  Act,
  ActFacets,
  ActListFilters,
  ActListItem,
  ActListResult,
  Lang,
  ActSummary,
  ArticleResult,
  DataSource,
  Edition,
  FaqAnswer,
  FaqQuestion,
  FaqTree,
  Decision,
  MonitorRun,
  MonitorSphere,
  RfArticle,
  RfConcordance,
  RfConcordanceEdit,
  ChangeReview,
  ExplainedChange,
  ExplainedRow,
  DecisionListItem,
  DecisionPositions,
  NormPracticeEntry,
  PracticeAct,
  PracticeHit,
  RefIndex,
  RelatedAct,
  StructureNode, ActBrief, ChangesFeed, EditionHistory, Part, StoredEdition } from "./types";

export const RF_EDITS = path.join(process.cwd(), "lib", "compare", "concordance_edits.json");

/** The lawyer's decisions over the RA-RF map; none yet: an empty layer. */
export async function readRfEdits(): Promise<Record<string, RfConcordanceEdit>> {
  try {
    return JSON.parse(await readRuntimeFile(RF_EDITS)) as Record<string, RfConcordanceEdit>;
  } catch {
    return {};
  }
}

export const CHANGE_REVIEWS = path.join(process.cwd(), "lib", "changes", "reviews.json");
export const SAFE_CHANGE_ID = /^\d+-art[\w.-]{1,20}$/;

/** The lawyer's decisions on explained changes (step 18). */
export async function readChangeReviews(): Promise<Record<string, ChangeReview>> {
  try {
    return JSON.parse(await readRuntimeFile(CHANGE_REVIEWS)) as Record<string, ChangeReview>;
  } catch {
    return {};
  }
}

/** A rejected card keeps its was -> became, without the explanation. */
function withReview<T extends { explained?: boolean; class: string }>(
  row: T,
  review: ChangeReview | undefined,
): T & { review: ChangeReview | null } {
  if (!review) return { ...row, review: null };
  return {
    ...row,
    review,
    explained: row.class !== "technical" && review.action === "approve" ? true : review.action === "reject" ? false : row.explained,
  };
}

const DATA_DIR = path.join(process.cwd(), "public", "data");


// A store is several megabytes: kept per process once read.
const editionStores = new Map<number, Promise<EditionStoreFile | null>>();
function loadEditions(actId: number): Promise<EditionStoreFile | null> {
  let p = editionStores.get(actId);
  if (!p) {
    p = readJson<EditionStoreFile>("editions", `${actId}.json`);
    editionStores.set(actId, p);
  }
  return p;
}

async function readJson<T>(...segments: string[]): Promise<T | null> {
  try {
    const raw = await readRuntimeFile(path.join(DATA_DIR, ...segments));
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

const SAFE_ID = /^[\w-]+$/;
const DECISION_ID = /^(cass|cc)-(\d{1,6})$/;
const PROCESSED_PRACTICE = path.join(
  process.cwd(),
  "data",
  "processed",
  "practice",
);

// The practice index and the positions are read once per process.
let practiceIndexP: Promise<Map<string, DecisionListItem>> | null = null;
function practiceIndex(): Promise<Map<string, DecisionListItem>> {
  practiceIndexP ??= readJson<DecisionListItem[]>("practice", "index.json").then(
    (list) => new Map((list ?? []).map((d) => [d.id, d])),
  );
  return practiceIndexP;
}
let practicePositionsP: Promise<Record<string, DecisionPositions>> | null = null;
function practicePositions(): Promise<Record<string, DecisionPositions>> {
  practicePositionsP ??= readJson<Record<string, DecisionPositions>>("practice", "positions.json").then(
    (x) => x ?? {},
  );
  return practicePositionsP;
}

function findArticle(nodes: StructureNode[], number: string): StructureNode | undefined {
  for (const node of nodes) {
    if (node.kind === "article" && node.number === number) return node;
    const nested = node.children && findArticle(node.children, number);
    if (nested) return nested;
  }
  return undefined;
}

function countArticles(nodes: StructureNode[]): number {
  return nodes.reduce(
    (n, node) => n + (node.kind === "article" ? 1 : 0) + countArticles(node.children ?? []),
    0,
  );
}

function toSummary(act: Act): ActSummary {
  const { arlis_id, lang, number, type, title, status, dates, base_id, original_id } = act;
  return {
    arlis_id,
    lang,
    number,
    type,
    title,
    status,
    dates,
    base_id,
    original_id,
    translations: act.translations,
    edition_valid: act.edition_valid,
    data_source: act.data_source,
    fetched_at: act.fetched_at,
    translation_outdated: act.translation_outdated ?? false,
    articles: countArticles(act.structure),
    organ: act.organs?.enacted_by ?? null,
    last_change: lastChange(act),
  };
}

function lastChange(act: Act): ActSummary["last_change"] {
  let newest: Act["editions"][number] | undefined;
  for (const e of act.editions) if (e.date && (!newest || e.date > newest.date!)) newest = e;
  return newest
    ? { date: newest.date!, changing_act: newest.changing_act, changing_act_id: newest.changing_act_id }
    : null;
}

const year = (a: ActSummary) => {
  const d = a.dates.adopted ?? a.dates.signed ?? a.dates.in_force;
  return d ? Number(d.slice(0, 4)) : null;
};

let titlesP: Promise<TitleIndex | null> | null = null;
/** Titles in three languages, official translations first, then AI ones (scripts/build_titles.py). */
function titleIndex() {
  titlesP ??= readJson<TitleIndex>("titles.json");
  return titlesP;
}

/** Rows of one language, each with the titles of its translations attached. */
async function listRows(lang: Lang): Promise<ActListItem[]> {
  const all = (await readJson<ActSummary[]>("index.json")) ?? [];
  const index = await titleIndex();
  const titles = new Map<number, ActListItem["titles"]>();
  for (const a of all) {
    const t = titles.get(a.original_id) ?? { ...index?.titles[String(a.original_id)] };
    t[a.lang] ??= a.title;
    titles.set(a.original_id, t);
  }
  return all
    .filter((a) => a.lang === lang)
    .map((a) => ({ ...a, titles: { ...titles.get(a.original_id), [a.lang]: a.title } }));
}

const SORTERS: Record<NonNullable<ActListFilters["sort"]>, (a: ActListItem, b: ActListItem) => number> = {
  adopted_desc: (a, b) => (b.dates.adopted ?? "").localeCompare(a.dates.adopted ?? ""),
  adopted_asc: (a, b) => (a.dates.adopted ?? "9").localeCompare(b.dates.adopted ?? "9"),
  changed_desc: (a, b) =>
    (b.edition_valid?.from ?? b.last_change?.date ?? "").localeCompare(
      a.edition_valid?.from ?? a.last_change?.date ?? "",
    ),
  title: (a, b) => a.title.localeCompare(b.title, a.lang),
};

/**
 * Reads the prototype working set from public/data:
 *   index.json               ActSummary[]
 *   acts/{arlis_id}.json     Act
 *   practice/{arlis_id}.json PracticeItem[]
 *   faq/questions.json       FaqQuestion[]  (step 10-11)
 *   faq/tree.json            FaqTree
 *   faq/answers/{id}.json    FaqAnswer (published only)
 *   faq/by_article.json      article -> answer ids
 */
export const fileSource: DataSource = {
  async getActList(filters: ActListFilters = {}): Promise<ActListResult> {
    const rows = await listRows(filters.lang ?? "hy");
    const q = filters.query?.trim().toLowerCase();
    const matched = rows.filter((a) => {
      const y = year(a);
      return (
        (!filters.type || a.type === filters.type) &&
        (!filters.status || a.status === filters.status) &&
        (!filters.organ || a.organ === filters.organ) &&
        (!filters.yearFrom || (y !== null && y >= filters.yearFrom)) &&
        (!filters.yearTo || (y !== null && y <= filters.yearTo)) &&
        (!q ||
          a.number.toLowerCase().includes(q) ||
          (["hy", "ru", "en"] as const).some((l) => a.titles[l]?.toLowerCase().includes(q)))
      );
    });
    matched.sort(SORTERS[filters.sort ?? "changed_desc"]);
    const offset = filters.offset ?? 0;
    const limit = filters.limit ?? 50;
    return { total: matched.length, items: matched.slice(offset, offset + limit) };
  },

  async getActFacets(lang: Lang = "hy"): Promise<ActFacets> {
    const rows = await listRows(lang);
    const uniq = (xs: (string | null | undefined)[]) =>
      [...new Set(xs.filter((x): x is string => !!x))].sort();
    const years = rows.map(year).filter((y): y is number => y !== null);
    return {
      types: uniq(rows.map((r) => r.type)),
      statuses: uniq(rows.map((r) => r.status)),
      organs: uniq(rows.map((r) => r.organ)),
      years: years.length ? { min: Math.min(...years), max: Math.max(...years) } : null,
    };
  },

  async getAct(arlisId: number): Promise<Act | null> {
    if (!Number.isInteger(arlisId) || arlisId <= 0) return null;
    return readJson<Act>("acts", `${arlisId}.json`);
  },

  async getArticle(address: string): Promise<ArticleResult | null> {
    const parsed = parseAddress(address);
    if (!parsed?.article) return null;
    const act = await this.getAct(parsed.arlisId);
    if (!act) return null;
    const article = findArticle(act.structure, parsed.article);
    if (!article) return null;

    const part = parsed.part ? article.parts?.find((p) => p.number === parsed.part) : undefined;
    if (parsed.part && !part) return null;
    const point = parsed.point ? part?.points?.find((p) => p.number === parsed.point) : undefined;
    if (parsed.point && !point) return null;

    return { address: parsed, act: toSummary(act), article, part, point };
  },

  async getEditions(arlisId: number): Promise<Edition[]> {
    return (await this.getAct(arlisId))?.editions ?? [];
  },

  async getPractice(address: string): Promise<PracticeHit[]> {
    const parsed = parseAddress(address);
    if (!parsed) return [];
    const scope = formatAddress(parsed);
    const byArt = await this.getPracticeByAct(parsed.arlisId);
    const [index, positions] = await Promise.all([practiceIndex(), practicePositions()]);
    const hits: PracticeHit[] = [];
    const seen = new Set<string>();
    for (const [art, entries] of Object.entries(byArt)) {
      for (const e of entries) {
        const addr = formatAddress({
          arlisId: parsed.arlisId,
          article: art,
          part: e.part ?? undefined,
          point: e.point ?? undefined,
        });
        // The norm itself or anything inside it; a decision on the whole article counts for its parts.
        const inside =
          addressWithin(addr, scope) ||
          (parsed.article === art && !e.part);
        if (!inside || seen.has(e.id)) continue;
        const decision = index.get(e.id);
        if (!decision) continue;
        seen.add(e.id);
        hits.push({
          decision,
          part: e.part,
          point: e.point,
          count: e.count,
          tagged: e.tagged,
          positions: positions[e.id]?.positions ?? [],
        });
      }
    }
    return hits.sort(
      (a, b) =>
        Number(b.positions.length > 0) - Number(a.positions.length > 0) ||
        Number(b.tagged) - Number(a.tagged) ||
        (b.decision.date ?? "").localeCompare(a.decision.date ?? ""),
    );
  },

  async getPracticeIndex(): Promise<DecisionListItem[]> {
    return [...(await practiceIndex()).values()];
  },

  async getPracticeByAct(actId: number): Promise<Record<string, NormPracticeEntry[]>> {
    if (!Number.isInteger(actId)) return {};
    return (
      (await readJson<Record<string, NormPracticeEntry[]>>("practice", "by_norm", `${actId}.json`)) ?? {}
    );
  },

  async getDecision(id: string): Promise<Decision | null> {
    if (!DECISION_ID.test(id)) return null;
    const pub = await readJson<Decision>("practice", "decisions", `${id}.json`);
    if (pub) return pub;
    // Decisions without legal positions are not in the committed set; the full download
    // (data/processed, not committed) has them when it is present.
    const [, prefix, n] = id.match(DECISION_ID)!;
    const dir = prefix === "cass" ? "cassation" : "concourt";
    const item = (await practiceIndex()).get(id);
    if (!item) return null;
    try {
      const raw = JSON.parse(
        await readRuntimeFile(path.join(PROCESSED_PRACTICE, dir, `${n}.json`)),
      ) as Decision & { parties?: unknown; api_url?: unknown };
      delete raw.parties;
      delete raw.api_url;
      return { ...raw, title: item.title };
    } catch {
      return null;
    }
  },

  async getDecisionPositions(id: string): Promise<DecisionPositions | null> {
    return (await practicePositions())[id] ?? null;
  },

  async getPracticePositions(): Promise<Record<string, DecisionPositions>> {
    return practicePositions();
  },

  async getPracticeActs(): Promise<Record<string, PracticeAct>> {
    return (await readJson<Record<string, PracticeAct>>("practice", "acts.json")) ?? {};
  },

  async getFaqQuestions(): Promise<FaqQuestion[]> {
    return (await readJson<FaqQuestion[]>("faq", "questions.json")) ?? [];
  },

  async getFaqTree(): Promise<FaqTree | null> {
    return readJson<FaqTree>("faq", "tree.json");
  },

  async getFaqAnswer(id: string): Promise<FaqAnswer | null> {
    if (!SAFE_ID.test(id)) return null;
    return readJson<FaqAnswer>("faq", "answers", `${id}.json`);
  },

  async getFaqArticleIndex(): Promise<Record<string, string[]>> {
    return (await readJson<Record<string, string[]>>("faq", "by_article.json")) ?? {};
  },

  async getFaqByArticle(article: string): Promise<FaqQuestion[]> {
    const map = await this.getFaqArticleIndex();
    const ids = new Set(map[article] ?? []);
    if (!ids.size) return [];
    return (await this.getFaqQuestions()).filter((q) => ids.has(q.id));
  },

  async getRelatedActs(ids: number[]): Promise<Record<number, RelatedAct>> {
    const refs = await loadRefs();
    const out: Record<number, RelatedAct> = {};
    for (const id of ids) {
      const r = refs.acts[String(id)];
      if (r) out[id] = { id, ...r };
    }
    return out;
  },

  async getRefIndex(): Promise<RefIndex> {
    const refs = await loadRefs();
    return { numbers: refs.numbers, lawTitles: refs.law_titles, bases: refs.bases ?? {} };
  },

  async getAiTranslation(originalId: number, lang: Lang): Promise<Act | null> {
    if (!Number.isInteger(originalId) || originalId <= 0 || lang === "hy") return null;
    return readJson<Act>("translations", `${originalId}.${lang}.json`);
  },

  async getActBrief(originalId: number): Promise<ActBrief | null> {
    if (!Number.isInteger(originalId) || originalId <= 0) return null;
    return readJson<ActBrief>("briefs", `${originalId}.json`);
  },

  async getEditionHistory(actId: number): Promise<EditionHistory | null> {
    const store = await loadEditions(actId);
    if (!store) return null;
    return {
      act_id: store.act_id,
      // Only the list: the texts stay in the store. Newest first by the day the edition took
      // effect, not by the date of the amending act (fix-review-01, A5).
      editions: sortEditions(store.editions).map((e) => ({
        id: e.id,
        date: e.date,
        changing_act: e.changing_act,
        changing_act_id: e.changing_act_id,
        current: e.current,
        available: e.available,
        valid: e.valid,
        source_url: e.source_url,
        fetched_at: e.fetched_at,
        data_source: e.data_source,
      })),
    };
  },

  async getEdition(editionId: number): Promise<Act | null> {
    const index =
      (await readJson<Record<string, number>>("editions", "index.json")) ?? {};
    const actId = index[String(editionId)];
    if (!actId) return null;
    const [store, current] = await Promise.all([
      loadEditions(actId),
      readJson<Act>("acts", `${actId}.json`),
    ]);
    if (!store || !current) return null;
    return decodeEdition(store, current, editionId, actId);
  },

  async getChanges(): Promise<ChangesFeed> {
    return (
      (await readJson<ChangesFeed>("changes.json")) ?? { data_date: null, window_days: 0, items: [] }
    );
  },

  async getMonitoring(): Promise<MonitorRun> {
    return (
      (await readJson<MonitorRun>("monitoring", "changes.json")) ?? { from: "", to: "", items: [] }
    );
  },

  async getExplainedIndex(): Promise<ExplainedRow[]> {
    const [rows, reviews] = await Promise.all([
      readJson<ExplainedRow[]>("explained", "index.json"),
      readChangeReviews(),
    ]);
    return (rows ?? []).map((r) => withReview(r, reviews[r.id]));
  },

  async getExplained(id: string): Promise<ExplainedChange | null> {
    if (!SAFE_CHANGE_ID.test(id)) return null;
    const [card, reviews] = await Promise.all([
      readJson<ExplainedChange>("explained", `${id}.json`),
      readChangeReviews(),
    ]);
    if (!card) return null;
    const out = withReview(card, reviews[id]);
    return out.class !== "technical" && !out.explained ? null : out;
  },

  async getRfConcordance(): Promise<Record<string, RfConcordance>> {
    const map = (await readJson<Record<string, RfConcordance>>("rf", "concordance.json")) ?? {};
    return applyRfEdits(map, await readRfEdits());
  },

  async getRfArticles(): Promise<Record<string, RfArticle>> {
    return (await readJson<Record<string, RfArticle>>("rf", "articles.json")) ?? {};
  },

  async getSpheres(): Promise<MonitorSphere[]> {
    try {
      const raw = await readRuntimeFile(path.join(process.cwd(), "lib", "monitoring", "topics.json"));
      return (JSON.parse(raw) as { spheres: MonitorSphere[] }).spheres.map(({ id, title }) => ({ id, title }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  },

  async getTitleIndex(): Promise<TitleIndex> {
    return (await titleIndex()) ?? { titles: {}, alias: {} };
  },

  async getAiTranslationIndex(): Promise<Record<number, Lang[]>> {
    let names: string[] = [];
    try {
      names = await readRuntimeDir(path.join(DATA_DIR, "translations"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const out: Record<number, Lang[]> = {};
    for (const n of names) {
      const m = n.match(/^(\d+)\.(ru|en)\.json$/);
      if (m) (out[Number(m[1])] ??= []).push(m[2] as Lang);
    }
    return out;
  },
};

interface RefsFile {
  acts: Record<string, Omit<RelatedAct, "id">>;
  numbers: RefIndex["numbers"];
  law_titles: RefIndex["lawTitles"];
  bases?: RefIndex["bases"];
}

// refs.json (scripts/build_refs.py) is read once per server process.
let refsPromise: Promise<RefsFile> | null = null;
function loadRefs(): Promise<RefsFile> {
  refsPromise ??= readJson<RefsFile>("refs.json").then(
    (r) => r ?? { acts: {}, numbers: {}, law_titles: {} },
  );
  return refsPromise;
}

/** Drops what this module keeps in memory, after the working set was rebuilt (lib/data/refresh.ts). */
export function resetFileCaches() {
  editionStores.clear();
  practiceIndexP = null;
  practicePositionsP = null;
  titlesP = null;
  refsPromise = null;
}
