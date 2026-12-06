// Comparison of editions (fix-review-01, A5) on 10 real changes of the Civil, Labour and Tax
// codes, rebuilt from the published edition stores (public/data/editions).
// Run: node --test --experimental-strip-types tests/compare/editions.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compareActs } from "../../lib/compare.ts";
import { decodeEdition, sortEditions, type EditionStoreFile } from "../../lib/data/edition-decode.ts";
import type { Act } from "../../lib/data/types.ts";
import { hasVisibleChange, normalizeText, withContext, type DiffPiece } from "../../lib/diff.ts";

const DATA = new URL("../../public/data/", import.meta.url);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, DATA), "utf8"));
const stores = new Map<number, { cur: Act; store: EditionStoreFile }>();
function edition(act: number, id: number) {
  if (!stores.has(act))
    stores.set(act, { cur: json(`acts/${act}.json`), store: json(`editions/${act}.json`) });
  const { cur, store } = stores.get(act)!;
  const e = id === act ? cur : decodeEdition(store, cur, id, act);
  assert.ok(e, `edition ${id} of ${act}`);
  return e;
}

const CC = 233594, LC = 227661, TC = 230455;
// [act, older edition, newer edition, unit, a fragment the change must highlight]
const CASES: [number, number, number, string, "ins" | "del", string][] = [
  [CC, 230025, 233594, "art-106", "ins", "Բաժնետիրական ընկերությունների"],
  [CC, 224245, 230025, "art-179", "ins", "3-րդ մասերով"],
  [CC, 224245, 230025, "art-188", "ins", "Ֆիզիկական"],
  [CC, 223634, 224245, "art-183", "ins", "տնային և թափառող"],
  [LC, 221446, 227661, "art-142", "ins", "Աշխատանքի"],
  [LC, 214702, 221446, "art-13", "ins", "2027"],
  [LC, 214702, 221446, "art-85", "ins", "Գրավոր"],
  [TC, 230171, 230455, "art-65", "ins", "միջազգային առևտրի"],
  [TC, 230030, 230171, "art-56", "ins", "8.1-ին"],
  [TC, 228650, 230030, "art-240", "del", "կենտրոնական բանկի"],
];

const marks = (ps: DiffPiece[]) => ps.filter((p) => p.op === "ins" || p.op === "del");
/** Unchanged characters a reader goes through before the first highlighted word. */
const before = (ps: DiffPiece[]) => {
  let n = 0;
  for (const p of ps) {
    if ((p.op === "ins" || p.op === "del") && /\S/.test(p.text)) return n;
    n += p.text.length;
  }
  return n;
};

for (const [act, from, to, key, op, fragment] of CASES) {
  test(`${act} ${from}→${to} ${key}: highlighted, near the top in "changes only"`, () => {
    const rows = compareActs(edition(act, from), edition(act, to));
    const row = rows.find((r) => r.key === key);
    assert.ok(row, "unit found");
    assert.equal(row.state, "changed");
    assert.ok(
      row.pieces.some((p) => p.op === op && p.text.includes(fragment)),
      `"${fragment}" highlighted as ${op}`,
    );
    const short = withContext(row.pieces);
    // every highlighted piece stays, in the same order
    assert.deepEqual(marks(short), marks(row.pieces));
    // the change is on screen: little unchanged text above it, at most 2 lines around each change
    assert.ok(before(short) <= 800, `unchanged text above the change: ${before(short)} chars`);
    for (const p of short)
      if (p.op === "eq") assert.ok(p.text.split("\n").length <= 4, "context of at most 2 lines a side");
  });
}

test("no unit is marked changed without a visible highlighted word", () => {
  const pairs = [...new Set(CASES.map(([a, f, t]) => `${a}:${f}:${t}`))];
  for (const pair of pairs) {
    const [act, from, to] = pair.split(":").map(Number);
    for (const r of compareActs(edition(act, from), edition(act, to)))
      if (r.state === "changed") assert.ok(hasVisibleChange(r.pieces), `${pair} ${r.key}`);
  }
});

test("spacing and typographic variants are not a change", () => {
  assert.equal(normalizeText("Ա`  բ \"գ\"  —  դ"), normalizeText("Ա՝ բ «գ» - դ"));
  assert.equal(normalizeText("uեփականության"), normalizeText("սեփականության"));
  const a = { structure: [{ kind: "article", number: "1", title: "Հոդված", parts: [{ number: "1", text: "Քաղաքացին`  իրավունք ունի" }] }] };
  const b = { structure: [{ kind: "article", number: "1", title: "Հոդված", parts: [{ number: "1", text: "Քաղաքացին՝ իրավունք ունի" }] }] };
  const rows = compareActs(a as never, b as never);
  assert.equal(rows.find((r) => r.key === "art-1")?.state, "same");
});

test("editions are ordered by the day they took effect", () => {
  const store: EditionStoreFile = json(`editions/${CC}.json`);
  const ids = sortEditions(store.editions).map((e) => e.id);
  // the act of 25.03.2026 took effect on 28.04.2026, after the act of 26.03.2026 (08.04.2026)
  assert.ok(ids.indexOf(224245) < ids.indexOf(223634));
  assert.equal(ids[0], CC);
});
