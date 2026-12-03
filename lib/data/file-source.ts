import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { addressWithin, formatAddress, parseAddress } from "./address";
import type {
  Act,
  ActListFilters,
  ActListResult,
  ActSummary,
  ArticleResult,
  DataSource,
  Edition,
  FaqEntry,
  PracticeItem,
  StructureNode,
} from "./types";

const DATA_DIR = path.join(process.cwd(), "public", "data");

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
  };
}

/**
 * Reads the prototype working set from public/data:
 *   index.json               ActSummary[]
 *   acts/{arlis_id}.json     Act
 *   practice/{arlis_id}.json PracticeItem[]
 *   faq/{id}.json            FaqEntry
 */
export const fileSource: DataSource = {
  async getActList(filters: ActListFilters = {}): Promise<ActListResult> {
    const all = (await readJson<ActSummary[]>("index.json")) ?? [];
    const q = filters.query?.trim().toLowerCase();
    const matched = all.filter(
      (a) =>
        (!filters.lang || a.lang === filters.lang) &&
        (!filters.type || a.type === filters.type) &&
        (!filters.status || a.status === filters.status) &&
        (!q || a.title.toLowerCase().includes(q) || a.number.toLowerCase().includes(q)),
    );
    const offset = filters.offset ?? 0;
    const limit = filters.limit ?? 50;
    return { total: matched.length, items: matched.slice(offset, offset + limit) };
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
};
