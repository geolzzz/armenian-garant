import assert from "node:assert/strict";
import { test } from "node:test";
import { isSyncedKey, mergeValues } from "../../lib/auth/store-keys.ts";

test("synced keys: the browser stores that follow the account, nothing else", () => {
  for (const k of ["profile", "bookmarks", "follows", "journal", "votes", "lawScale", "marks:233594"])
    assert.ok(isSyncedKey(k), k);
  for (const k of ["ag-check-saved", "recent-searches", "marks:", "marks:abc", "theme", "bookmarks2"])
    assert.ok(!isSyncedKey(k), k);
});

test("lists are joined without repeats, newest first", () => {
  const account = [{ id: 29, title: "ГК", at: "2026-12-01T00:00:00Z" }];
  const browser = [
    { id: 29, title: "ГК (old copy)", at: "2026-11-01T00:00:00Z" },
    { id: 7, title: "ТК", at: "2026-12-05T00:00:00Z" },
  ];
  assert.deepEqual(
    (mergeValues(account, browser) as { id: number; title: string }[]).map((x) => [x.id, x.title]),
    [[7, "ТК"], [29, "ГК"]],
  );
});

test("journal queries are matched by kind and text", () => {
  const merged = mergeValues(
    [{ kind: "search", q: "залог", at: "2026-12-02T00:00:00Z" }],
    [
      { kind: "search", q: "залог", at: "2026-12-01T00:00:00Z" },
      { kind: "ask", q: "залог", at: "2026-12-03T00:00:00Z" },
    ],
  ) as { kind: string }[];
  assert.deepEqual(merged.map((x) => x.kind), ["ask", "search"]);
});

test("objects merge key by key with the account winning; scalars keep the account's", () => {
  assert.deepEqual(mergeValues({ a: 1, b: 2 }, { b: 3, c: 4 }), { a: 1, b: 2, c: 4 });
  assert.equal(mergeValues(3, 1), 3);
  assert.equal(mergeValues(undefined, 1), 1);
  assert.equal(mergeValues(null, "lawyer"), "lawyer");
});
