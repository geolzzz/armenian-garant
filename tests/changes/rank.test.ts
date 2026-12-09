// Step 18: order of explained changes for the reader's profile.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importanceFor, profileNote, sortForProfile } from "../../lib/changes/rank.ts";
import type { ExplainedRow } from "../../lib/data/types.ts";

const row = (id: string, who: ExplainedRow["who"], date = "2026-09-01", cls: ExplainedRow["class"] = "substantive"): ExplainedRow => ({
  id, base_id: 51, act_id: 227661, code: "labour", act_title: "", edition_id: 227661, old_edition_id: 221446,
  date, changing_acts: [], article: id, article_title: "", class: cls, who, technical_line: null,
  summary: null, units: 1, explained: cls !== "technical",
});

test("importance counts only the profiles of the reader's audience", () => {
  const r = row("1", [{ profile: "employers", importance: "high" }, { profile: "foreigners", importance: "low" }]);
  assert.equal(importanceFor(r, "accountant"), 3);
  assert.equal(importanceFor(r, "relocant"), 1);
  assert.equal(importanceFor(r, "lawyer"), 3);
  assert.equal(importanceFor(row("2", [{ profile: "banks", importance: "high" }]), "relocant"), 0);
});

test("feed: most important for the profile first, technical last", () => {
  const rows = [
    row("tech", null, "2026-11-01", "technical"),
    row("low", [{ profile: "tenants", importance: "low" }], "2026-10-01"),
    row("high", [{ profile: "foreigners", importance: "high" }], "2026-07-01"),
    row("acc", [{ profile: "accountants", importance: "high" }], "2026-08-01"),
  ];
  assert.deepEqual(sortForProfile(rows, "relocant").map((r) => r.id), ["high", "low", "acc", "tech"]);
  assert.deepEqual(sortForProfile(rows, "accountant").map((r) => r.id), ["acc", "low", "high", "tech"]);
});

test("profile note prefers the reader's audience", () => {
  const by = { employers: "E", accountants: "A" };
  const who: ExplainedRow["who"] = [{ profile: "employers", importance: "high" }, { profile: "accountants", importance: "medium" }];
  assert.equal(profileNote(by, who, "accountant")?.note, "E");
  assert.equal(profileNote(by, [{ profile: "accountants", importance: "high" }], "accountant")?.note, "A");
  assert.equal(profileNote(by, who, "relocant"), null);
  assert.equal(profileNote(by, who, null)?.note, "E");
});
