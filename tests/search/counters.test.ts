// fix-review-01, A4: the counters of the search page agree with each other and with the list.
//   SEARCH_SERVER=http://localhost:3124 node --test --experimental-strip-types tests/search/counters.test.ts
// For 10 queries: "All" equals the sum of the kinds, and with a kind selected the number of
// results equals that kind's counter (a hit by requisites counts as one result of its kind).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const SERVER = process.env.SEARCH_SERVER;
const QUERIES = [
  "ГК 15",
  "ТК 159",
  "ՔՕ 332",
  "исковая давность",
  "ежегодный отпуск",
  "աշխատանքային պայմանագիր",
  "налог на прибыль",
  "Civil Code art. 8",
  "государственная пошлина",
  "ՀՕ-239",
];

// Queries answered by requisites: the act or article found counts in "Laws and codes".
const BY_REQUISITES = new Set(["ГК 15", "ТК 159", "ՔՕ 332", "Civil Code art. 8", "ՀՕ-239"]);

async function page(q: string, group?: string) {
  const u = new URL(`${SERVER}/ru/search`);
  u.searchParams.set("q", q);
  if (group) u.searchParams.set("group", group);
  const html = await (await fetch(u)).text();
  const counts: Record<string, number> = {};
  for (const m of html.matchAll(/data-kind="(\w+)" data-count="(\d+)"/g)) counts[m[1]] = Number(m[2]);
  const total = Number(/data-total="(\d+)"/.exec(html)?.[1] ?? NaN);
  return { counts, total };
}

describe("search counters", { skip: SERVER ? false : "SEARCH_SERVER is not set" }, () => {
  for (const q of QUERIES) {
    it(q, { timeout: 60_000 }, async () => {
      const { counts } = await page(q);
      const kinds = ["laws", "sub", "practice", "faq", "clarifications", "drafts"];
      const sum = kinds.reduce((s, k) => s + (counts[k] ?? 0), 0);
      assert.equal(counts.all, sum, `"All" ${counts.all} != sum of kinds ${sum}`);
      if (BY_REQUISITES.has(q)) assert.ok(counts.laws >= 1, `hit by requisites not counted: laws ${counts.laws}`);
      for (const g of ["laws", "sub"]) {
        const filtered = await page(q, g);
        assert.equal(filtered.total, counts[g], `${g}: ${filtered.total} results, counter ${counts[g]}`);
      }
    });
  }
});
