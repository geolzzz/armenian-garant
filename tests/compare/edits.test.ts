// Step 16: the lawyer's decisions over the RA-RF map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRfEdits } from "../../lib/compare/edits.ts";
import type { RfConcordance } from "../../lib/data/types.ts";

const row = (): RfConcordance => ({
  ra_address: "227661:art113",
  ra_base: "51:art113",
  ra_title: "Աշխատանքային պայմանագիրը լուծելը",
  rf_addresses: ["rf:102074279:art81", "rf:102074279:art77"],
  match: "partial",
  matches: [
    { rf: "rf:102074279:art81", match: "partial", confidence: 0.6, note: "" },
    { rf: "rf:102074279:art77", match: "partial", confidence: 0.5, note: "" },
  ],
  note: "",
  review: true,
});
const at = "2026-12-05T10:00:00Z";

test("confirm keeps only the articles the lawyer kept and leaves the queue", () => {
  const out = applyRfEdits(
    { "51:art113": row() },
    {
      "51:art113": {
        action: "confirm",
        rf_addresses: ["rf:102074279:art81", "rf:999:art1"],
        reviewer: "A",
        comment: "",
        at,
      },
    },
  );
  assert.deepEqual(out["51:art113"].rf_addresses, ["rf:102074279:art81"]);
  assert.equal(out["51:art113"].match, "partial");
  assert.equal(out["51:art113"].review, false);
  assert.equal(out["51:art113"].reviewed?.by, "A");
});

test("reject leaves no counterpart, so the article gets no «Как в России»", () => {
  const out = applyRfEdits(
    { "51:art113": row() },
    {
      "51:art113": {
        action: "reject",
        rf_addresses: [],
        reviewer: "A",
        comment: "другой предмет",
        at,
      },
    },
  );
  assert.deepEqual(out["51:art113"].rf_addresses, []);
  assert.equal(out["51:art113"].match, "none");
});

test("an edit for a row no longer in the map is ignored; the map itself is not changed", () => {
  const map = { "51:art113": row() };
  const out = applyRfEdits(map, {
    "51:art999": {
      action: "reject",
      rf_addresses: [],
      reviewer: "A",
      comment: "x",
      at,
    },
  });
  assert.equal(out["51:art999"], undefined);
  assert.equal(map["51:art113"].review, true);
});
