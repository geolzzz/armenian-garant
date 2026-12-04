// B7: no double full stop after a long date; one set of review status names everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fixLongDate } from "../../components/format.ts";

const LOCALES = ["hy", "ru", "en"] as const;
const messages = Object.fromEntries(
  LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf-8"))]),
) as Record<(typeof LOCALES)[number], Record<string, Record<string, unknown>>>;

function strings(x: unknown, path = ""): [string, string][] {
  if (typeof x === "string") return [[path, x]];
  if (x && typeof x === "object")
    return Object.entries(x).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

test("a long date inside a sentence gives no double full stop", () => {
  for (const l of LOCALES) {
    const date = fixLongDate(
      new Intl.DateTimeFormat(l, { dateStyle: "long", timeZone: "UTC" }).format(new Date("2026-12-03")),
    );
    for (const [path, s] of strings(messages[l])) {
      if (!s.includes("{date}")) continue;
      const out = s.replaceAll("{date}", date);
      assert.ok(!/\.\./.test(out) && !/[.։]\s*[.։]/.test(out), `${l} ${path}: ${out}`);
    }
  }
  assert.equal(fixLongDate("3 декабря 2026 г."), "3 декабря 2026 года");
});

test("review statuses: one vocabulary in all languages", () => {
  const keys = ["draft", "auto_verified", "needs_fix", "lawyer_approved", "rejected"];
  for (const l of LOCALES) {
    const st = messages[l].Status as Record<string, string>;
    for (const k of keys) assert.ok(st?.[k], `${l}: Status.${k}`);
    assert.equal(new Set(keys.map((k) => st[k])).size, keys.length, `${l}: names differ`);
    // the old parallel vocabularies are gone
    assert.equal(messages[l].Admin?.statusName, undefined, `${l}: Admin.statusName`);
    assert.equal(messages[l].Review, undefined, `${l}: Review`);
    assert.equal(messages[l].Act?.briefStatus_needs_fix, undefined, `${l}: Act.briefStatus_*`);
  }
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
    });
  for (const f of [...walk("app"), ...walk("components")]) {
    const src = readFileSync(f, "utf-8");
    assert.ok(!/statusName\.\$|"ai_checked"|briefStatus_/.test(src), `${f} uses an old status name`);
  }
});
