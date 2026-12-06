/**
 * Fills units.tsv, the full-text search vectors (step 15, stage 3; db/migrations/0002).
 *
 *   npx tsx scripts/db/index_search.mts            units of current editions that have no vector yet
 *   npx tsx scripts/db/index_search.mts --rebuild  every vector again (drops and rebuilds the index)
 *
 * The stems come from lib/search/normalize.ts, the code the in-memory engine uses, so the database
 * and the engine find the same words. The vector is written as a tsvector literal (no parser, no
 * dictionary): the title's stems carry weight A, the text's weight D, positions keep word order
 * for phrase search. Run after scripts/db/import_acts.py; DATABASE_URL as for the other scripts.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { terms } from "../../lib/search/normalize.ts";

const KINDS = ["article", "body", "annex"];
const BATCH = 2000;
const MAX_POS = 16383; // the largest position a tsvector keeps

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = path.join(process.cwd(), ".env.local");
  if (existsSync(env)) {
    const line = readFileSync(env, "utf8")
      .split("\n")
      .find((l) => l.startsWith("DATABASE_URL="));
    if (line) return line.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "");
  }
  throw new Error("DATABASE_URL is not set (see .env.example)");
}

const quote = (t: string) => `'${t.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

/** tsvector literal: 'stem':1A,4A 'other':2 ... */
export function vectorOf(title: string | null, text: string): string {
  const pos = new Map<string, string[]>();
  let n = 0;
  const add = (s: string, weight: "A" | "") => {
    for (const t of terms(s)) {
      n = Math.min(n + 1, MAX_POS);
      const list = pos.get(t) ?? [];
      // a lexeme keeps at most 256 positions
      if (list.length < 256) list.push(`${n}${weight}`);
      pos.set(t, list);
    }
  };
  if (title) add(title, "A");
  add(text, "");
  return [...pos.entries()].map(([t, p]) => `${quote(t)}:${p.join(",")}`).join(" ");
}

async function main() {
  const rebuild = process.argv.includes("--rebuild");
  const db = new Client({ connectionString: databaseUrl() });
  await db.connect();
  const t0 = Date.now();
  if (rebuild) {
    await db.query("DROP INDEX IF EXISTS units_tsv");
    await db.query("UPDATE units SET tsv = NULL WHERE tsv IS NOT NULL");
  }
  // the vectors of units that stopped being current are not needed: search reads current editions
  let last = 0;
  let done = 0;
  for (;;) {
    const { rows } = await db.query<{ id: string; title: string | null; text: string }>(
      `SELECT u.id, u.title, u.text FROM units u JOIN acts a USING (arlis_id)
       WHERE u.id > $1 AND u.tsv IS NULL AND u.kind = ANY($2) AND a.is_current
       ORDER BY u.id LIMIT $3`,
      [last, KINDS, BATCH],
    );
    if (!rows.length) break;
    const ids = rows.map((r) => r.id);
    const vectors = rows.map((r) => vectorOf(r.title, r.text));
    await db.query(
      `UPDATE units u SET tsv = v.tsv::tsvector
       FROM unnest($1::bigint[], $2::text[]) AS v(id, tsv) WHERE u.id = v.id`,
      [ids, vectors],
    );
    last = Number(ids[ids.length - 1]);
    done += rows.length;
    if (done % 50_000 < BATCH)
      console.log(`${done} units, ${Math.round(done / ((Date.now() - t0) / 1000))}/s`);
  }
  if (rebuild) {
    console.log("building the index…");
    await db.query("SET maintenance_work_mem = '1GB'");
    await db.query("CREATE INDEX units_tsv ON units USING gin (tsv) WHERE tsv IS NOT NULL");
  }
  await db.query("ANALYZE units");
  console.log(`done: ${done} units in ${Math.round((Date.now() - t0) / 1000)} s`);
  await db.end();
}

// run only when started as a script, not when imported (vectorOf is used by tests)
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
