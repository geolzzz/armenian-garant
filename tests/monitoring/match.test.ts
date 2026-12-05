// Monitoring (step 14): which changes a subscription catches, and how a description's norm
// markers are split for links. The cases are shared with the Telegram bot's tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  followsAny,
  matchOf,
  NO_FOLLOWS,
  normKey,
  type Follows,
  type MonitorItem,
} from "../../lib/monitoring/match.ts";
import { summaryPieces } from "../../lib/monitoring/summary.ts";

const data = JSON.parse(
  readFileSync(new URL("./match_cases.json", import.meta.url), "utf-8"),
) as {
  items: Record<string, MonitorItem>;
  cases: { item: string; follows: Follows; expect: unknown }[];
};

test("subscriptions catch changes: norm before act before sphere", () => {
  for (const c of data.cases)
    assert.deepEqual(
      matchOf(data.items[c.item], c.follows),
      c.expect,
      `${c.item} ${JSON.stringify(c.follows)}`,
    );
});

test("norm keys and empty subscriptions", () => {
  assert.equal(normKey(29, "15"), "29:art15");
  assert.equal(followsAny(NO_FOLLOWS), false);
  assert.equal(followsAny({ ...NO_FOLLOWS, acts: [1] }), true);
});

test("description markers become norm pieces", () => {
  assert.deepEqual(summaryPieces("Փոխվել է [[233594:art15]]։"), [
    "Փոխվել է ",
    { actId: 233594, article: "15", label: "full" },
    "։",
  ]);
  assert.deepEqual(summaryPieces("без ссылок"), ["без ссылок"]);
  assert.deepEqual(summaryPieces("[[1:art2]]"), [
    { actId: 1, article: "2", label: "full" },
  ]);
});

test("the word or the number already written is not repeated", () => {
  assert.deepEqual(summaryPieces("статьи [[9:art205]] и [[9:art207]]"), [
    "статьи ",
    { actId: 9, article: "205", label: "number" },
    " и ",
    { actId: 9, article: "207", label: "number" },
  ]);
  // "Статья [[…:art106]]" -> "Статья 106"
  assert.deepEqual(summaryPieces("Статья [[9:art106]] дополнена"), [
    "Статья ",
    { actId: 9, article: "106", label: "number" },
    " дополнена",
  ]);
  // "Статьи 21 [[…:art21]] и 23 [[…:art23]]" -> "Статьи 21 и 23"
  assert.deepEqual(
    summaryPieces("Статьи 21 [[9:art21]] и 23 [[9:art23]] вводят"),
    [
      "Статьи ",
      { actId: 9, article: "21", label: "number" },
      " и ",
      { actId: 9, article: "23", label: "number" },
      " вводят",
    ],
  );
  // "Article 5 ([[…:art5]])" -> "Article 5"
  assert.deepEqual(summaryPieces("Article 5 ([[9:art5]]) now"), [
    "Article ",
    { actId: 9, article: "5", label: "number" },
    " now",
  ]);
  assert.deepEqual(summaryPieces("Հոդված [[9:art7]]-ում"), [
    "Հոդված ",
    { actId: 9, article: "7", label: "number" },
    "-ում",
  ]);
});

test("the published feed is well formed", () => {
  const run = JSON.parse(
    readFileSync(
      new URL("../../public/data/monitoring/changes.json", import.meta.url),
      "utf-8",
    ),
  ) as { from: string; to: string; items: MonitorItem[] };
  assert.ok(run.from < run.to);
  const ids = new Set<string>();
  for (const it of run.items) {
    assert.ok(!ids.has(it.id), `duplicate ${it.id}`);
    ids.add(it.id);
    assert.match(it.date, /^\d{4}-\d{2}-\d{2}$/);
    for (const l of ["hy", "ru", "en"] as const) {
      const s = it.summary?.[l];
      if (!s) continue;
      for (const p of summaryPieces(s))
        if (typeof p !== "string")
          assert.ok(
            p.actId === it.act_id || p.actId === it.from_act_id,
            `${it.id}: marker of another act ${p.actId}`,
          );
    }
  }
});
