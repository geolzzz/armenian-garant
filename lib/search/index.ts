import "server-only";

import { workingSet as dataSource } from "@/lib/data";
import type { Lang } from "@/lib/data/types";
import { SearchEngine, type SearchParams, type SearchResponse } from "./engine";
import { pgActsByTitle, pgInterpret, pgSearchText } from "./pg";

// One engine per server process, shared through globalThis so route handlers, pages and the
// warm-up in instrumentation.ts reuse it (and dev reloads do not rebuild it every time).
const g = globalThis as { __searchEngine?: Promise<SearchEngine> };

async function build(): Promise<SearchEngine> {
  const t0 = Date.now();
  const langs: Lang[] = ["hy", "ru", "en"];
  const rows = (
    await Promise.all(
      langs.map((lang) => dataSource.getActList({ lang, limit: 100_000 })),
    )
  ).flatMap((r) => r.items);
  const all = [];
  for (const summary of rows) {
    const act = await dataSource.getAct(summary.arlis_id);
    if (act) all.push({ summary, act });
  }
  const engine = new SearchEngine(all);
  console.log(
    `[search] index ready: ${engine.size.documents} documents, ${Date.now() - t0} ms`,
  );
  return engine;
}

export function getSearchEngine(): Promise<SearchEngine> {
  g.__searchEngine ??= build().catch((err) => {
    g.__searchEngine = undefined;
    throw err;
  });
  return g.__searchEngine;
}

/**
 * Search for the page and the API. With DATA_SOURCE=pg the in-memory engine answers for the
 * working set (the main codes and laws, ranked and interpreted as before) and PostgreSQL adds the
 * rest of the ARLIS base after it (step 15, stage 3). Otherwise the engine alone.
 */
export async function search(p: SearchParams): Promise<SearchResponse> {
  const engine = await getSearchEngine();
  const base = engine.search(p);
  if (process.env.DATA_SOURCE !== "pg") return base;
  const t0 = performance.now();
  const exclude = engine.baseIds();
  const c = base.citation;
  const inWorkingSet = (id?: number) => !!id && !!engine.summary(id);

  // a reference the working set did not resolve may name an act elsewhere in the base
  let interpretation = base.interpretation;
  let scopeAct = p.actId;
  let words = base.q;
  if ((!interpretation || interpretation.kind === "missing") && c.actNumber) {
    const found = await pgInterpret(c, exclude);
    if (found) {
      interpretation = found;
      if (found.kind === "act" || found.kind === "norm") scopeAct = found.act!.arlis_id;
    }
  }
  if (c.codeBase || c.actNumber || c.article || c.date) words = c.rest;
  if (interpretation?.kind === "norm" && !c.rest) words = "";
  // the working set's own act was found: its articles are already in the engine's answer
  const scopedToWorkingSet =
    inWorkingSet(scopeAct) ||
    ((interpretation?.kind === "act" || interpretation?.kind === "norm") &&
      inWorkingSet(interpretation.act?.arlis_id));
  const replaced = interpretation !== base.interpretation;

  const titleQuery = words || (interpretation ? "" : base.q);
  const [text, moreActs] = await Promise.all([
    words.trim() && !scopedToWorkingSet
      ? pgSearchText(words, { ...p, actId: scopeAct }, scopeAct ? [] : exclude)
      : null,
    titleQuery && !scopeAct
      ? pgActsByTitle(titleQuery, p, exclude, 6 - base.acts.length)
      : [],
  ]);

  const groups = replaced ? (text?.groups ?? []) : [...base.groups, ...(text?.groups ?? [])];
  const groupCounts = replaced
    ? { laws: text?.groupCounts.laws ?? 0, sub: text?.groupCounts.sub ?? 0 }
    : {
        laws: base.groupCounts.laws + (text?.groupCounts.laws ?? 0),
        sub: base.groupCounts.sub + (text?.groupCounts.sub ?? 0),
      };
  let totalHits = replaced ? (text?.total ?? 0) : base.totalHits + (text?.total ?? 0);
  let directGroup = base.directGroup;
  if (replaced && (interpretation?.kind === "norm" || interpretation?.kind === "act") && interpretation.act) {
    directGroup = interpretation.act.type && ["constitution", "code", "law"].includes(interpretation.act.type) ? "laws" : "sub";
    groupCounts[directGroup]++;
    if (!p.group || p.group === directGroup) totalHits++;
  }
  return {
    ...base,
    interpretation,
    acts: [...base.acts, ...moreActs],
    groups: groups.slice(0, Math.max(p.limit ?? 30, base.groups.length)),
    totalHits,
    groupCounts,
    directGroup,
    widened: base.widened || (!base.groups.length && !!text?.widened),
    tookMs: base.tookMs + Math.round(performance.now() - t0),
  };
}

export { parseCitation, parseJump, normAnchor } from "./citation";
export type * from "./engine";
