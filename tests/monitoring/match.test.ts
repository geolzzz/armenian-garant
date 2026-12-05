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
  assert.deepEqual(
    summaryPieces("Փոխվել է [[233594:art15]] և [[233594:art17.1]]։"),
    [
      "Փոխվել է ",
      { actId: 233594, article: "15" },
      " և ",
      { actId: 233594, article: "17.1" },
      "։",
    ],
  );
  assert.deepEqual(summaryPieces("без ссылок"), ["без ссылок"]);
  assert.deepEqual(summaryPieces("[[1:art2]]"), [{ actId: 1, article: "2" }]);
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
