import "server-only";

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { addressWithin, formatAddress, parseAddress } from "./address";
import type {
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
  FaqEntry,
  PracticeItem,
  RefIndex,
  RelatedAct,
  StructureNode, ActBrief, ChangesFeed, EditionHistory, Part, StoredEdition } from "./types";

const DATA_DIR = path.join(process.cwd(), "public", "data");

interface EditionStoreFile {
  act_id: number;
  editions: (StoredEdition & { tree?: number[]; preamble?: number; parts?: number })[];
  nodes: unknown[];
}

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
    const raw = await readFile(path.join(DATA_DIR, ...segments), "utf8");
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

const SAFE_ID = /^[\w-]+$/;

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

/** Rows of one language, each with the titles of its translations attached. */
async function listRows(lang: Lang): Promise<ActListItem[]> {
  const all = (await readJson<ActSummary[]>("index.json")) ?? [];
  const titles = new Map<number, Partial<Record<Lang, string>>>();
  for (const a of all) {
    const t = titles.get(a.original_id) ?? {};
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
 *   faq/{id}.json            FaqEntry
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
          Object.values(a.titles).some((t) => t?.toLowerCase().includes(q)))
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

  async getPractice(address: string): Promise<PracticeItem[]> {
    const parsed = parseAddress(address);
    if (!parsed) return [];
    const scope = formatAddress(parsed);
    const items = (await readJson<PracticeItem[]>("practice", `${parsed.arlisId}.json`)) ?? [];
    // Decisions on the norm itself or on anything inside it (an article includes its parts).
    return items.filter((item) => item.addresses.some((a) => addressWithin(a, scope)));
  },

  async getFaq(id: string): Promise<FaqEntry | null> {
    if (!SAFE_ID.test(id)) return null;
    return readJson<FaqEntry>("faq", `${id}.json`);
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
    return { numbers: refs.numbers, lawTitles: refs.law_titles };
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
      // Only the list: the texts stay in the store.
      editions: store.editions.map((e) => ({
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
    const row = store?.editions.find((e) => e.id === editionId);
    if (!store || !current || !row?.tree) return null;
    const node = (i: number) => store.nodes[i] as Record<string, unknown>;
    const structure: StructureNode[] = [];
    const stack: { depth: number; node: StructureNode }[] = [];
    for (let i = 0; i < row.tree.length; i += 2) {
      const depth = row.tree[i];
      const raw = { ...node(row.tree[i + 1]) };
      if (typeof raw.parts === "number")
        raw.parts = (node(raw.parts) as { parts: (Part | number)[] }).parts.map(
          // Parts are stored as separate nodes (ids); the "kind" tag is dropped.
          (p) => {
            if (typeof p !== "number") return p;
            const { kind: _kind, ...part } = node(p);
            void _kind;
            if (Array.isArray(part.points))
              part.points = part.points.map((x: unknown) => {
                if (typeof x !== "number") return x;
                const { kind: _k, ...pt } = node(x);
                void _k;
                return pt;
              });
            return part as unknown as Part;
          },
        );
      const n = { ...raw, children: [] } as unknown as StructureNode;
      while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
      if (stack.length) stack[stack.length - 1].node.children!.push(n);
      else structure.push(n);
      stack.push({ depth, node: n });
    }
    return {
      ...current,
      arlis_id: editionId,
      original_id: editionId,
      translations: {},
      translation_outdated: false,
      edition_valid: row.valid ?? undefined,
      source_url: row.source_url ?? `https://www.arlis.am/hy/acts/${editionId}`,
      fetched_at: row.fetched_at ?? current.fetched_at,
      data_source: row.data_source ?? current.data_source,
      preamble: (node(row.preamble!) as { text: string[] }).text,
      parts: (node(row.parts!) as { parts: Part[] }).parts,
      structure,
      historic: {
        current_id: actId,
        date: row.date,
        changing_act: row.changing_act,
      },
    };
  },

  async getChanges(): Promise<ChangesFeed> {
    return (
      (await readJson<ChangesFeed>("changes.json")) ?? { data_date: null, window_days: 0, items: [] }
    );
  },

  async getAiTranslationIndex(): Promise<Record<number, Lang[]>> {
    let names: string[] = [];
    try {
      names = await readdir(path.join(DATA_DIR, "translations"));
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
}

// refs.json (scripts/build_refs.py) is read once per server process.
let refsPromise: Promise<RefsFile> | null = null;
function loadRefs(): Promise<RefsFile> {
  refsPromise ??= readJson<RefsFile>("refs.json").then(
    (r) => r ?? { acts: {}, numbers: {}, law_titles: {} },
  );
  return refsPromise;
}
