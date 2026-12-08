import "server-only";

import { Pool } from "pg";
import type { ActSummary, Lang } from "@/lib/data/types";
import { terms } from "./normalize";
import { normAnchor, normalizeActNumber, type Citation } from "./citation";
import {
  actGroup,
  mark,
  queryLang,
  slotsOf,
  snippetOf,
  type ActGroup,
  type Hit,
  type HitGroup,
  type Interpretation,
  type SearchParams,
} from "./engine";

/**
 * Step 15, stage 3: full-text search over the whole ARLIS base in PostgreSQL (units.tsv,
 * db/migrations/0002, scripts/db/index_search.mts). The query is built from the same stems and
 * synonym slots as the in-memory engine; ranking follows its boosts (title, active, code,
 * language of the query). Only current editions are searched.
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

const CANDIDATES = 600; // ranked hits read per query; groups and snippets come from them
const LAW_TYPES = ["constitution", "code", "law"];

const lexeme = (t: string) => `'${t.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

/** tsquery text for the words: slots joined by AND / OR / FOLLOWED BY, synonyms as alternatives. */
export function tsqueryOf(
  words: string,
  combine: "and" | "or" | "phrase",
  titlesOnly = false,
): { query: string; wanted: Set<string>; parts: string[] } | null {
  const slots = slotsOf(terms(words));
  if (!slots.length) return null;
  const wanted = new Set<string>();
  const w = titlesOnly ? "A" : "";
  const parts = slots.map((alts, i) => {
    alts.flat().forEach((t) => wanted.add(t));
    const last = i === slots.length - 1;
    const forms = (combine === "phrase" ? alts.slice(0, 1) : alts).map((seq) => {
      const lex = seq.map((t, k) => {
        // the last word typed may be unfinished: prefix match, as the engine does
        const prefix = last && seq.length === 1 && k === 0 && t.length >= 4 && alts.length === 1;
        const flags = `${prefix ? "*" : ""}${w}`;
        return flags ? `${lexeme(t)}:${flags}` : lexeme(t);
      });
      return lex.length > 1 ? `(${lex.join(" <-> ")})` : lex[0];
    });
    return forms.length > 1 ? `(${forms.join(" | ")})` : forms[0];
  });
  const op = combine === "and" ? " & " : combine === "or" ? " | " : " <-> ";
  return { query: parts.join(op), wanted, parts };
}

interface Row {
  id: string;
  arlis_id: number;
  kind: "article" | "body" | "annex";
  article: string | null;
  part: string | null;
  title: string | null;
  text: string;
  ord: number;
  score: number;
  type: string | null;
  laws_total: string;
  sub_total: string;
}

function anchorOf(r: Pick<Row, "kind" | "article" | "part">): { anchor: string; label: string } {
  if (r.kind === "article" && r.article) return { anchor: normAnchor(r.article), label: r.article };
  if (r.kind === "annex") return { anchor: `annex-${r.part}`, label: "" };
  return { anchor: `body-p${r.part}`, label: "" };
}

export interface PgTextResult {
  groups: HitGroup[];
  total: number;
  groupCounts: Record<ActGroup, number>;
  widened: boolean;
}

/**
 * Articles of current editions matching the words, grouped by act. `excludeBases`: acts the
 * in-memory engine already searched (the working set), so nothing is shown twice.
 */
export async function pgSearchText(
  words: string,
  p: SearchParams,
  excludeBases: number[],
): Promise<PgTextResult> {
  const empty: PgTextResult = { groups: [], total: 0, groupCounts: { laws: 0, sub: 0 }, widened: false };
  const mode = p.mode ?? "auto";
  const titlesOnly = p.scope === "titles";
  const run = async (combine: "and" | "or" | "phrase") => {
    const q = tsqueryOf(words, combine, titlesOnly);
    if (!q) return null;
    const within = p.within?.trim() ? tsqueryOf(p.within, "and", titlesOnly) : null;
    const args: unknown[] = [q.query, p.prefer ?? queryLang(words), LAW_TYPES];
    const arg = (v: unknown) => {
      args.push(v);
      return `$${args.length}`;
    };
    const where = ["u.tsv @@ q.q", "a.is_current"];
    if (within) where.push(`u.tsv @@ ${arg(within.query)}::tsquery`);
    if (excludeBases.length) where.push(`NOT (COALESCE(a.base_id, a.arlis_id) = ANY(${arg(excludeBases)}::int[]))`);
    if (p.actId) where.push(`a.arlis_id = ${arg(p.actId)}`);
    if (p.lang) where.push(`a.lang = ${arg(p.lang)}`);
    if (p.type) where.push(`a.type = ${arg(p.type)}`);
    if (p.status) where.push(`a.status = ${arg(p.status)}`);
    if (p.organ) where.push(`a.organ = ${arg(p.organ)}`);
    if (p.yearFrom) where.push(`a.year >= ${arg(p.yearFrom)}`);
    if (p.yearTo) where.push(`a.year <= ${arg(p.yearTo)}`);
    const groupFilter =
      p.group === "laws" ? "WHERE m.laws" : p.group === "sub" ? "WHERE NOT m.laws" : "";
    const order = p.sort === "date" ? "m.day DESC NULLS LAST, m.score DESC" : "m.score DESC";
    const { rows } = await db().query<Row>(
      `WITH q AS (SELECT $1::tsquery AS q),
       m AS (
         SELECT u.id, u.arlis_id, u.kind, u.article, u.part, u.title, u.text, u.ord, a.type,
                a.type = ANY($3) AS laws,
                COALESCE(a.edition_from, a.adopted) AS day,
                -- weights {D, C, B, A}: the article title counts three times the text, as in the engine
                ts_rank('{0.33, 0, 0, 1}'::float4[], u.tsv, q.q, 1)
                  * CASE WHEN a.status = 'active' THEN 1.15 ELSE 1 END
                  * CASE WHEN a.type IN ('code', 'constitution') THEN 1.1 ELSE 1 END
                  * CASE WHEN a.lang = $2 THEN 1.6 WHEN a.lang = 'hy' THEN 1.05 ELSE 1 END AS score
         FROM units u JOIN acts a USING (arlis_id), q
         WHERE ${where.join(" AND ")}
       ),
       c AS (SELECT count(*) FILTER (WHERE laws) AS laws_total, count(*) FILTER (WHERE NOT laws) AS sub_total FROM m)
       SELECT m.id, m.arlis_id, m.kind, m.article, m.part, m.title, m.text, m.ord, m.score, m.type,
              c.laws_total, c.sub_total
       FROM m, c ${groupFilter}
       ORDER BY ${order} LIMIT ${CANDIDATES}`,
      args,
    );
    return { rows, wanted: q.wanted, query: q.query, within: within?.query ?? null, args };
  };

  let r = await run(mode === "any" ? "or" : mode === "phrase" ? "phrase" : "and");
  if (!r) return empty;
  let widened = false;
  const count = (x: NonNullable<typeof r>) =>
    x.rows.length ? Number(x.rows[0].laws_total) + Number(x.rows[0].sub_total) : 0;
  if (mode === "auto" && count(r) < 5) {
    const wide = await run("or");
    if (wide && count(wide) > count(r)) {
      r = wide;
      widened = true;
    }
  }
  if (!r.rows.length) return { ...empty, widened };

  const groupCounts = { laws: Number(r.rows[0].laws_total), sub: Number(r.rows[0].sub_total) };
  const total = p.group ? groupCounts[p.group] : groupCounts.laws + groupCounts.sub;

  // acts in the order of their best hit
  const byAct = new Map<number, Row[]>();
  for (const row of r.rows) {
    const list = byAct.get(row.arlis_id) ?? [];
    list.push(row);
    byAct.set(row.arlis_id, list);
  }
  const shown = [...byAct.keys()].slice(0, p.limit ?? 30);
  const [summaries, counts] = await Promise.all([
    db().query<{ summary: ActSummary }>("SELECT summary FROM acts WHERE arlis_id = ANY($1::int[])", [shown]),
    db().query<{ arlis_id: number; n: string }>(
      `SELECT arlis_id, count(*) AS n FROM units WHERE arlis_id = ANY($1::int[]) AND tsv @@ $2::tsquery
       ${r.within ? "AND tsv @@ $3::tsquery" : ""} GROUP BY arlis_id`,
      r.within ? [shown, r.query, r.within] : [shown, r.query],
    ),
  ]);
  const summary = new Map(summaries.rows.map((x) => [x.summary.arlis_id, x.summary]));
  const perAct = new Map(counts.rows.map((x) => [x.arlis_id, Number(x.n)]));
  const groups: HitGroup[] = [];
  for (const id of shown) {
    const act = summary.get(id);
    if (!act) continue;
    groups.push({
      act,
      total: perAct.get(id) ?? byAct.get(id)!.length,
      hits: byAct
        .get(id)!
        .slice(0, 5)
        .map((row): Hit => {
          const found = new Set<string>();
          const { anchor, label } = anchorOf(row);
          return {
            id: `${row.arlis_id}:${anchor}`,
            actId: row.arlis_id,
            anchor,
            label,
            title: mark(row.title ?? "", r!.wanted, found),
            snippet: snippetOf(row.text, r!.wanted, found),
            score: row.score,
            words: [...found],
            order: row.ord,
          };
        }),
    });
  }
  return { groups, total, groupCounts, widened };
}

/**
 * Articles of current Armenian acts in force ranked for keywords, any word may match: the
 * retrieval step of the AI lawyer over the rest of the base (lib/ai/context.ts), as
 * engine.rankArticles is for the working set. `actIds`: only these acts; otherwise acts outside
 * `excludeBases`.
 */
export async function pgRankArticles(
  q: string,
  opts: { limit: number; excludeBases: number[]; actIds?: number[] },
): Promise<{ actId: number; baseId: number; article: string; score: number }[]> {
  const query = tsqueryOf(q, "or");
  const titled = tsqueryOf(q, "or", true);
  if (!query || !titled) return [];
  // An OR query alone lets one frequent word ("ուժ", "մեջ") rank long articles high. Each article
  // also gets the share of the query's words it holds (cov) and the share found in its title
  // (tcov): an article titled with the question's words is usually the one asked about.
  const n = query.parts.length;
  const args: unknown[] = [query.query, opts.limit, query.parts, titled.parts, n];
  const where = [
    "u.tsv @@ $1::tsquery",
    "u.kind = 'article'",
    "a.is_current",
    "a.lang = 'hy'",
    "a.status = 'active'",
    // an amending act's text lives on in the consolidated edition it changed: cite that one
    "NOT a.is_amending",
  ];
  if (opts.actIds?.length) where.push(`a.arlis_id = ANY($${args.push(opts.actIds)}::int[])`);
  else if (opts.excludeBases.length)
    where.push(`NOT (COALESCE(a.base_id, a.arlis_id) = ANY($${args.push(opts.excludeBases)}::int[]))`);
  const { rows } = await db().query<{ actId: number; baseId: number; article: string; score: number }>(
    `SELECT "actId", "baseId", article,
            r * (0.25 + cov / $5) ^ 2 * (1 + 2 * tcov / $5)
              * CASE WHEN type IN ('code', 'constitution', 'law') THEN 1.2 ELSE 1 END AS score
     FROM (
       SELECT u.arlis_id AS "actId", COALESCE(a.base_id, a.arlis_id) AS "baseId", u.article, a.type,
              ts_rank('{0.33, 0, 0, 1}'::float4[], u.tsv, $1::tsquery, 1) AS r,
              (SELECT count(*) FROM unnest($3::tsquery[]) s WHERE u.tsv @@ s)::float8 AS cov,
              (SELECT count(*) FROM unnest($4::tsquery[]) s WHERE u.tsv @@ s)::float8 AS tcov
       FROM units u JOIN acts a USING (arlis_id)
       WHERE ${where.join(" AND ")}
     ) x
     ORDER BY score DESC LIMIT $2`,
    args,
  );
  return rows;
}

/** Current Armenian acts whose title contains every stem of the words, laws first. */
export async function pgActsByTitle(
  words: string,
  p: Pick<SearchParams, "type" | "status">,
  excludeBases: number[],
  limit: number,
): Promise<ActSummary[]> {
  const stems = terms(words).filter((t) => t.length >= 3).slice(0, 6);
  if (!stems.length || limit <= 0) return [];
  const args: unknown[] = [stems.map((s) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`), LAW_TYPES, excludeBases, limit];
  const where = ["a.is_current", "a.lang = 'hy'", "lower(a.title) LIKE ALL($1::text[])", "NOT (COALESCE(a.base_id, a.arlis_id) = ANY($3::int[]))"];
  if (p.type) where.push(`a.type = $${args.push(p.type)}`);
  if (p.status) where.push(`a.status = $${args.push(p.status)}`);
  const { rows } = await db().query<{ summary: ActSummary }>(
    `SELECT a.summary FROM acts a WHERE ${where.join(" AND ")}
     ORDER BY (a.type = ANY($2)) DESC, (a.status = 'active') DESC, length(a.title) ASC LIMIT $4`,
    args,
  );
  return rows.map((r) => r.summary);
}

/** An act (and article) named by number, among current Armenian acts outside the working set. */
export async function pgInterpret(c: Citation, excludeBases: number[]): Promise<Interpretation | null> {
  if (!c.actNumber) return null;
  const digits = c.actNumber.value.match(/\d+/)?.[0];
  if (!digits) return null;
  const { rows } = await db().query<{ summary: ActSummary }>(
    `SELECT summary FROM acts WHERE is_current AND lang = 'hy' AND number LIKE $1
       AND NOT (COALESCE(base_id, arlis_id) = ANY($2::int[]))`,
    [`%${digits}%`, excludeBases],
  );
  const want = c.actNumber.value;
  const exact = rows.map((r) => r.summary).filter((a) => normalizeActNumber(a.number) === want);
  const list = exact.length || c.actNumber.strict
    ? exact
    : rows.map((r) => r.summary).filter((a) => normalizeActNumber(a.number) === `${want}-Ն`);
  if (list.length > 1) return { kind: "acts", acts: list };
  const act = list[0];
  if (!act) return null;
  if (!c.article) return { kind: "act", act, href: `/acts/${act.arlis_id}` };
  const art = await db().query<{ title: string | null }>(
    "SELECT title FROM units WHERE address = $1",
    [`${act.arlis_id}:art${c.article}`],
  );
  if (!art.rows.length) return { kind: "missing", act, article: c.article };
  return {
    kind: "norm",
    act,
    article: c.article,
    part: c.part,
    point: c.point,
    articleTitle: art.rows[0].title ?? undefined,
    href: `/acts/${act.arlis_id}#${normAnchor(c.article, c.part, c.point)}`,
  };
}

export const groupOf = (a: ActSummary): ActGroup => actGroup(a.type);
export type { Lang };
