// Norm numbers in legal form (fix-review-01, B4).
//   node --test --experimental-strip-types tests/ui/norm-label.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { addressShort, normShort } from "../../lib/cite.ts";

test("article, part and point are not joined with dots", () => {
  const n = { article: "180", part: "1", point: "3" };
  assert.equal(normShort(n, "ru"), "ст. 180, ч. 1, п. 3");
  assert.equal(normShort(n, "en"), "Article 180(1)(3)");
  assert.equal(normShort(n, "hy"), "հոդված 180, մաս 1, կետ 3");
  // an inserted article keeps its dot
  assert.equal(normShort({ article: "109.1", part: "2" }, "ru"), "ст. 109.1, ч. 2");
  assert.equal(normShort({ article: "109.1" }, "en"), "Article 109.1");
  assert.equal(addressShort("110888:art15:p2:pt3", "ru"), "ст. 15, ч. 2, п. 3");
  assert.equal(addressShort("233594:art204.1:p2", "en"), "Article 204.1(2)");
});

test("practice: a dotted article number is an article of the act, checked against its structure", () => {
  const dir = new URL("../../public/data/practice/decisions/", import.meta.url);
  const acts = new Map<number, Set<string>>();
  const articlesOf = (id: number) => {
    if (!acts.has(id)) {
      const set = new Set<string>();
      try {
        const act = JSON.parse(readFileSync(new URL(`../../public/data/acts/${id}.json`, import.meta.url), "utf8"));
        const walk = (ns: { kind: string; number: string; children?: unknown[] }[]) => {
          for (const n of ns) {
            if (n.kind === "article") set.add(n.number);
            walk((n.children ?? []) as typeof ns);
          }
        };
        walk(act.structure ?? []);
      } catch {
        /* act outside the working set */
      }
      acts.set(id, set);
    }
    return acts.get(id)!;
  };
  let checked = 0;
  for (const f of readdirSync(dir)) {
    const d = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    for (const n of d.norms ?? []) {
      if (!n.address || !n.article.includes(".")) continue;
      const id = Number(n.address.split(":")[0]);
      const arts = articlesOf(id);
      if (!arts.size) continue;
      assert.ok(arts.has(n.article), `${d.id}: article ${n.article} of ${id}`);
      assert.equal(n.address.split(":")[1], `art${n.article}`);
      checked++;
    }
  }
  assert.ok(checked >= 5, `dotted articles checked: ${checked}`);
});
