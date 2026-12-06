import "server-only";

import { workingSet as dataSource } from "@/lib/data";
import type { Lang } from "@/lib/data/types";
import { SearchEngine } from "./engine";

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

export { parseCitation, parseJump, normAnchor } from "./citation";
export type * from "./engine";
