// Dates are formatted by hand, the same on the server and in any browser. Chromium has no
// Armenian Intl data and wrote "05/05/1998" where Node wrote "05.05.1998": a hydration error on
// /hy/acts and English dates on Armenian pages (found by a crawl of a fresh local build).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  formatDate,
  formatDateTime,
  longDate,
} from "../../components/format.ts";

test("short and long dates in three languages", () => {
  assert.equal(formatDate("hy", "1998-05-05"), "05.05.1998");
  assert.equal(formatDate("ru", "1998-05-05"), "05.05.1998");
  assert.equal(formatDate("en", "1998-05-05"), "05/05/1998");
  assert.equal(formatDate("ru", "2026-12-03T14:30:00Z"), "03.12.2026");
  assert.equal(formatDate("ru", null), "");
  assert.equal(formatDate("ru", "not a date"), "");
  assert.equal(longDate("hy", "2026-12-03"), "03 դեկտեմբերի, 2026 թվականի");
  assert.equal(longDate("ru", "2026-05-01"), "1 мая 2026 года");
  assert.equal(longDate("en", "2026-12-03"), "December 3, 2026");
  assert.equal(
    longDate("ru", new Date("2026-12-03T23:59:00Z")),
    "3 декабря 2026 года",
  );
  assert.match(
    formatDateTime("ru", "2026-12-03T14:07:00Z"),
    /^\d\d\.\d\d\.2026, \d\d:\d\d$/,
  );
});

test("the interface formats no date with Intl (browser locale data differs)", () => {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
    });
  const bad = ["app", "components", "lib"]
    .flatMap(walk)
    .filter((f) =>
      /format\.dateTime|Intl\.DateTimeFormat|toLocaleDateString|toLocaleTimeString|useFormatter|getFormatter/.test(
        readFileSync(f, "utf-8"),
      ),
    );
  assert.deepEqual(bad, []);
});

test("Armenian messages leave numbers to plain substitution (no # or {n, number})", () => {
  // Intl formats "#" and "{n, number}": Node writes 1387 for hy, Chromium 1,387.
  const hy = JSON.parse(readFileSync("messages/hy.json", "utf-8"));
  const all = (x: unknown): string[] =>
    typeof x === "string"
      ? [x]
      : x && typeof x === "object"
        ? Object.values(x).flatMap(all)
        : [];
  assert.deepEqual(
    all(hy).filter((s) => /#|,\s*(number|plural|selectordinal)\b/.test(s)),
    [],
  );
});
