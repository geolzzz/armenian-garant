import "server-only";

import { Pool } from "pg";
import { fileSource } from "./file-source";
import type {
  Act,
  ActFacets,
  ActListFilters,
  ActListItem,
  ActListResult,
  ActSummary,
  DataSource,
  Lang,
} from "./types";

/**
 * Step 15, stage 2: the acts come from PostgreSQL (db/migrations, scripts/db/import_acts.py), so
 * the whole ARLIS base is available, not only the working set. The rest (practice, editorial
 * answers, RF map, translations, editions store) still comes from files and moves over later;
 * the methods of fileSource that call this.getAct() read the act from the database too.
 */

let pool: Pool | null = null;
function db(): Pool {
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
  });
  return pool;
}

const LANGS: Lang[] = ["hy", "ru", "en"];

/** "50%_off" -> a LIKE pattern that matches it literally. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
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
    return rows[0]?.doc ?? null;
  },
};
