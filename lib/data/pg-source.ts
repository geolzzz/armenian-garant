import "server-only";

import { db } from "@/lib/db";
import { applyRfEdits } from "../compare/edits";
import { addressWithin, formatAddress, parseAddress } from "./address";
import { fileSource, readRfEdits } from "./file-source";
import type {
  Act,
  ActFacets,
  ActListFilters,
  ActListItem,
  ActListResult,
  ActSummary,
  DataSource,
  Decision,
  DecisionListItem,
  DecisionPositions,
  FaqAnswer,
  FaqQuestion,
  FaqTree,
  Lang,
  NormPracticeEntry,
  PracticeAct,
  PracticeHit,
  RfArticle,
  RfConcordance,
} from "./types";

/**
 * Step 15, stage 2: the acts (scripts/db/import_acts.py), court practice, editorial answers and the
 * RA-RF map (scripts/db/import_side.py) come from PostgreSQL, so the whole ARLIS base is available,
 * not only the working set. Still from files: AI translations and briefs, the editions store, the
 * change feeds and monitoring, the lawyer's decisions; the methods of fileSource that call
 * this.getAct() read the act from the database too.
 */


const LANGS: Lang[] = ["hy", "ru", "en"];
const DECISION_ID = /^(cass|cc)-\d{1,6}$/;
const SAFE_ID = /^[\w-]+$/;

async function rows<T>(sql: string, args: unknown[] = []): Promise<T[]> {
  return (await db().query(sql, args)).rows as T[];
}

/** key -> data of a two-column table. */
async function keyed<T>(table: "rf_concordance" | "rf_articles" | "practice_acts"): Promise<Record<string, T>> {
  const out: Record<string, T> = {};
  for (const r of await rows<{ key: string; data: T }>(`SELECT key, data FROM ${table}`)) out[r.key] = r.data;
  return out;
}

/** "50%_off" -> a LIKE pattern that matches it literally. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * ARLIS links a translation to the Armenian edition it was made for, and a new consolidated
 * edition often has none of its own. As in the working set (scripts/build_public_set.py), an
 * Armenian edition without a translation gets the newest translation of an earlier edition of the
 * same act, and that translation is marked outdated (translation_of = the edition it translates)
 * and points to the current Armenian edition.
 */
async function withTranslations(act: Act): Promise<Act> {
  if (act.lang === "hy") {
    const have = act.translations ?? {};
    if (have.ru && have.en) return act;
    const found = await rows<{ lang: Lang; arlis_id: number }>(
      `SELECT DISTINCT ON (t.lang) t.lang, t.arlis_id
       FROM acts t JOIN acts o ON o.arlis_id = t.original_id
       WHERE t.lang IN ('ru', 'en') AND o.lang = 'hy' AND t.original_id <= $2
         AND COALESCE(o.base_id, o.arlis_id) = $1
       ORDER BY t.lang, t.original_id DESC, t.arlis_id DESC`,
      [act.base_id ?? act.arlis_id, act.arlis_id],
    );
    if (!found.length) return act;
    const translations = { ...have };
    for (const f of found) translations[f.lang] ??= f.arlis_id;
    return { ...act, translations };
  }
  const cur = await rows<{ arlis_id: number }>(
    `SELECT c.arlis_id FROM acts o
     JOIN acts c ON COALESCE(c.base_id, c.arlis_id) = COALESCE(o.base_id, o.arlis_id)
                AND c.lang = 'hy' AND c.is_current
     WHERE o.arlis_id = $1`,
    [act.original_id],
  );
  const current = cur[0]?.arlis_id;
  if (!current || current === act.original_id) return act;
  return { ...act, translation_of: act.translation_of ?? act.original_id, translation_outdated: true, original_id: current };
}

const ORDER: Record<NonNullable<ActListFilters["sort"]>, string> = {
  changed_desc:
    "COALESCE(a.edition_from::text, a.summary->'last_change'->>'date', '') DESC, a.arlis_id DESC",
  adopted_desc: "COALESCE(a.adopted::text, '') DESC, a.arlis_id DESC",
  adopted_asc: "COALESCE(a.adopted::text, '9') ASC, a.arlis_id ASC",
  title: "a.title ASC, a.arlis_id ASC",
};

export const pgSource: DataSource = {
  ...fileSource,

  async getActList(filters: ActListFilters = {}): Promise<ActListResult> {
    const lang = filters.lang ?? "hy";
    const titleIndex = await fileSource.getTitleIndex();
    // one row per act: its current edition (db/migrations/0002, refresh_current)
    const where = ["a.lang = $1", "a.is_current"];
    const args: unknown[] = [lang];
    const arg = (v: unknown) => {
      args.push(v);
      return `$${args.length}`;
    };
    if (filters.type) where.push(`a.type = ${arg(filters.type)}`);
    if (filters.status) where.push(`a.status = ${arg(filters.status)}`);
    if (filters.organ) where.push(`a.organ = ${arg(filters.organ)}`);
    if (filters.yearFrom) where.push(`a.year >= ${arg(filters.yearFrom)}`);
    if (filters.yearTo) where.push(`a.year <= ${arg(filters.yearTo)}`);
    const q = filters.query?.trim().toLowerCase();
    if (q) {
      // titles of the act in any language: its translations in the base, and AI titles
      const aiIds = Object.entries(titleIndex.titles)
        .filter(([, t]) => LANGS.some((l) => t[l]?.toLowerCase().includes(q)))
        .map(([id]) => Number(id));
      const p = arg(likePattern(q));
      where.push(
        `(lower(a.number) LIKE ${p} OR EXISTS (SELECT 1 FROM acts s WHERE s.original_id = a.original_id AND s.is_current AND lower(s.title) LIKE ${p})` +
          (aiIds.length ? ` OR a.original_id = ANY(${arg(aiIds)}::int[])` : "") +
          ")",
      );
    }
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 500);
    const offset = Math.max(filters.offset ?? 0, 0);
    const { rows } = await db().query<{ summary: ActSummary; total: string }>(
      `SELECT a.summary, count(*) OVER () AS total FROM acts a WHERE ${where.join(" AND ")}
       ORDER BY ${ORDER[filters.sort ?? "changed_desc"]} LIMIT ${arg(limit)} OFFSET ${arg(offset)}`,
      args,
    );
    let total = rows.length ? Number(rows[0].total) : 0;
    if (!rows.length && offset > 0) {
      const c = await db().query<{ n: string }>(
        `SELECT count(*) AS n FROM acts a WHERE ${where.join(" AND ")}`,
        args.slice(0, args.length - 2),
      );
      total = Number(c.rows[0].n);
    }
    // titles in three languages, as fileSource builds them
    const originals = [...new Set(rows.map((r) => r.summary.original_id))];
    const siblings = originals.length
      ? (
          await db().query<{ original_id: number; lang: Lang; title: string }>(
            "SELECT original_id, lang, title FROM acts WHERE original_id = ANY($1::int[]) AND is_current",
            [originals],
          )
        ).rows
      : [];
    const titles = new Map<number, ActListItem["titles"]>();
    for (const s of siblings) {
      const t = titles.get(s.original_id) ?? { ...titleIndex.titles[String(s.original_id)] };
      t[s.lang] ??= s.title;
      titles.set(s.original_id, t);
    }
    return {
      total,
      items: rows.map(({ summary: a }) => ({
        ...a,
        titles: {
          ...(titles.get(a.original_id) ?? titleIndex.titles[String(a.original_id)]),
          [a.lang]: a.title,
        },
      })),
    };
  },

  async getActFacets(lang: Lang = "hy"): Promise<ActFacets> {
    const [types, statuses, organs, years] = await Promise.all([
      db().query<{ v: string }>("SELECT DISTINCT type AS v FROM acts WHERE lang = $1 AND is_current AND type IS NOT NULL ORDER BY 1", [lang]),
      db().query<{ v: string }>("SELECT DISTINCT status AS v FROM acts WHERE lang = $1 AND is_current AND status IS NOT NULL ORDER BY 1", [lang]),
      db().query<{ v: string }>("SELECT DISTINCT organ AS v FROM acts WHERE lang = $1 AND is_current AND organ IS NOT NULL AND organ <> '' ORDER BY 1", [lang]),
      db().query<{ min: number | null; max: number | null }>("SELECT min(year) AS min, max(year) AS max FROM acts WHERE lang = $1 AND is_current", [lang]),
    ]);
    const y = years.rows[0];
    return {
      types: types.rows.map((r) => r.v),
      statuses: statuses.rows.map((r) => r.v),
      organs: organs.rows.map((r) => r.v),
      years: y?.min != null && y.max != null ? { min: y.min, max: y.max } : null,
    };
  },

  async getAct(arlisId: number): Promise<Act | null> {
    if (!Number.isInteger(arlisId) || arlisId <= 0) return null;
    const { rows } = await db().query<{ doc: Act }>("SELECT doc FROM acts WHERE arlis_id = $1", [arlisId]);
    const act = rows[0]?.doc ?? null;
    return act ? withTranslations(act) : null;
  },

  // ---- court practice: by base act, so it shows on the current edition of any act

  async getPracticeIndex(): Promise<DecisionListItem[]> {
    return (await rows<{ summary: DecisionListItem }>(
      "SELECT summary FROM decisions ORDER BY date DESC NULLS LAST, id",
    )).map((r) => r.summary);
  },

  async getPracticeByAct(actId: number): Promise<Record<string, NormPracticeEntry[]>> {
    if (!Number.isInteger(actId) || actId <= 0) return {};
    const list = await rows<NormPracticeEntry & { article: string }>(
      `SELECT n.article, n.decision_id AS id, n.part, n.point, n.count, n.tagged, n.edition_id
       FROM decision_norms n
       WHERE n.base_id = (SELECT COALESCE(base_id, arlis_id) FROM acts WHERE arlis_id = $1)
         -- only articles this edition has, as scripts/practice/link_norms.py does for the working set
         AND EXISTS (SELECT 1 FROM units u WHERE u.address = $1::text || ':art' || n.article)
       ORDER BY n.article, split_part(n.decision_id, '-', 1), split_part(n.decision_id, '-', 2)::int`,
      [actId],
    );
    const out: Record<string, NormPracticeEntry[]> = {};
    for (const { article, ...e } of list) (out[article] ??= []).push(e);
    return out;
  },

  async getPractice(address: string): Promise<PracticeHit[]> {
    const parsed = parseAddress(address);
    if (!parsed) return [];
    const scope = formatAddress(parsed);
    const byArt = await this.getPracticeByAct(parsed.arlisId);
    const ids = [...new Set(Object.values(byArt).flat().map((e) => e.id))];
    if (!ids.length) return [];
    const found = await rows<{ id: string; summary: DecisionListItem; positions: DecisionPositions | null }>(
      "SELECT id, summary, positions FROM decisions WHERE id = ANY($1::text[])",
      [ids],
    );
    const byId = new Map(found.map((d) => [d.id, d]));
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
        // the norm itself or anything inside it; a decision on the whole article counts for its parts
        const inside = addressWithin(addr, scope) || (parsed.article === art && !e.part);
        const d = byId.get(e.id);
        if (!inside || !d || seen.has(e.id)) continue;
        seen.add(e.id);
        hits.push({
          decision: d.summary,
          part: e.part,
          point: e.point,
          count: e.count,
          tagged: e.tagged,
          positions: d.positions?.positions ?? [],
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

  async getDecision(id: string): Promise<Decision | null> {
    if (!DECISION_ID.test(id)) return null;
    return (await rows<{ doc: Decision | null }>("SELECT doc FROM decisions WHERE id = $1", [id]))[0]?.doc ?? null;
  },

  async getDecisionPositions(id: string): Promise<DecisionPositions | null> {
    if (!DECISION_ID.test(id)) return null;
    return (await rows<{ positions: DecisionPositions | null }>(
      "SELECT positions FROM decisions WHERE id = $1",
      [id],
    ))[0]?.positions ?? null;
  },

  async getPracticePositions(): Promise<Record<string, DecisionPositions>> {
    const out: Record<string, DecisionPositions> = {};
    for (const r of await rows<{ id: string; positions: DecisionPositions }>(
      "SELECT id, positions FROM decisions WHERE positions IS NOT NULL",
    ))
      out[r.id] = r.positions;
    return out;
  },

  async getPracticeActs(): Promise<Record<string, PracticeAct>> {
    return keyed<PracticeAct>("practice_acts");
  },

  // ---- editorial answers

  async getFaqQuestions(): Promise<FaqQuestion[]> {
    return (await rows<{ data: FaqQuestion }>("SELECT data FROM faq_questions ORDER BY ord")).map((r) => r.data);
  },

  async getFaqTree(): Promise<FaqTree | null> {
    return (await rows<{ data: FaqTree }>("SELECT data FROM site_documents WHERE key = 'faq_tree'"))[0]?.data ?? null;
  },

  async getFaqAnswer(id: string): Promise<FaqAnswer | null> {
    if (!SAFE_ID.test(id)) return null;
    return (await rows<{ data: FaqAnswer }>("SELECT data FROM faq_answers WHERE id = $1", [id]))[0]?.data ?? null;
  },

  async getFaqArticleIndex(): Promise<Record<string, string[]>> {
    const out: Record<string, string[]> = {};
    for (const r of await rows<{ article: string; answer_id: string }>(
      "SELECT article, answer_id FROM faq_norms ORDER BY article, answer_id",
    ))
      (out[r.article] ??= []).push(r.answer_id);
    return out;
  },

  // ---- RA -> RF map (the lawyer's decisions are applied on top, as with files)

  async getRfConcordance(): Promise<Record<string, RfConcordance>> {
    return applyRfEdits(await keyed<RfConcordance>("rf_concordance"), await readRfEdits());
  },

  async getRfArticles(): Promise<Record<string, RfArticle>> {
    return keyed<RfArticle>("rf_articles");
  },
};
