// Titles in the interface language and in normal case (fix-review-01, B1).
//   node --test --experimental-strip-types tests/ui/titles.test.ts
// With TITLES_SERVER=http://localhost:3124 the Labour Code card is checked in the Russian interface.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, test } from "node:test";
import { displayCase, isAllCaps, localTitle } from "../../components/titles.ts";

test("capitals become normal case; abbreviations, numbers and names stay", () => {
  assert.equal(
    displayCase("ՀՀ ԱՇԽԱՏԱՆՔԱՅԻՆ ՕՐԵՆՍԳԻՐՔ", "hy"),
    "ՀՀ աշխատանքային օրենսգիրք",
  );
  assert.equal(displayCase("ТРУДОВОЙ КОДЕКС РА", "ru"), "Трудовой кодекс РА");
  assert.equal(
    displayCase("ЗАКОН РА НАЛОГОВЫЙ КОДЕКС", "ru"),
    "Налоговый кодекс РА",
  );
  assert.equal(
    displayCase("ГРАЖДАНСКИЙ КОДЕКС РЕСПУБЛИКИ АРМЕНИЯ", "ru"),
    "Гражданский кодекс Республики Армения",
  );
  assert.equal(
    displayCase("LABOUR CODE OF THE REPUBLIC OF ARMENIA", "en"),
    "Labour Code of the Republic of Armenia",
  );
  assert.equal(
    displayCase("ԳԼՈՒԽ 1. ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ", "hy"),
    "Գլուխ 1. Ընդհանուր դրույթներ",
  );
  assert.equal(
    displayCase(
      "ԿԱՌԱՎԱՐՈՒԹՅԱՆ ՈՐՈՇՈՒՄԸ «ՊԵՏԱԿԱՆ ՏՈՒՐՔԻ ՄԱՍԻՆ» ՕՐԵՆՔԻ ԿԻՐԱՌՄԱՆ ՄԱՍԻՆ N 123-Ն",
      "hy",
    ),
    "Կառավարության որոշումը «Պետական տուրքի մասին» օրենքի կիրառման մասին N 123-Ն",
  );
  // a title already in normal case is left alone
  assert.equal(
    displayCase("ՀՀ Քրեական օրենսգիրք", "hy"),
    "ՀՀ Քրեական օրենսգիրք",
  );
});

test("title in the interface language, Armenian as subtitle; untranslated marked", () => {
  const t = { hy: "ՀՀ ԱՇԽԱՏԱՆՔԱՅԻՆ ՕՐԵՆՍԳԻՐՔ", ru: "ТРУДОВОЙ КОДЕКС РА" };
  assert.deepEqual(localTitle(t, "ru"), {
    text: "Трудовой кодекс РА",
    lang: "ru",
    original: "ՀՀ աշխատանքային օրենսգիրք",
    untranslated: false,
    ai: false,
  });
  const en = localTitle(t, "en");
  assert.equal(en.lang, "hy");
  assert.equal(en.untranslated, true);
  assert.equal(localTitle({ ...t, ai: ["ru"] }, "ru").ai, true);
  assert.equal(localTitle(t, "hy").untranslated, false);
});

test("the main codes have Russian titles in the title index", () => {
  const ix = JSON.parse(
    readFileSync(
      new URL("../../public/data/titles.json", import.meta.url),
      "utf8",
    ),
  );
  for (const id of [227661, 233594, 230455])
    assert.ok(ix.titles[id]?.ru, `ru title of ${id}`);
});

const SERVER = process.env.TITLES_SERVER;
describe(
  "Labour Code card, Russian interface",
  { skip: SERVER ? false : "TITLES_SERVER is not set" },
  () => {
    it(
      "title and contents in Russian, normal case",
      { timeout: 120_000 },
      async () => {
        const html = await (await fetch(`${SERVER}/ru/acts/227661`)).text();
        const h1 = /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1] ?? "";
        assert.equal(h1, "Трудовой кодекс РА");
        assert.ok(!isAllCaps(h1));
        assert.ok(
          html.includes("ՀՀ աշխատանքային օրենսգիրք"),
          "Armenian title as subtitle",
        );
        const toc = html.slice(
          html.indexOf("data-toc"),
          html.indexOf("data-toc") + 200_000,
        );
        const ru = (toc.match(/>Статья \d/g) ?? []).length;
        const hy = (toc.match(/>Հոդված \d/g) ?? []).length;
        assert.ok(
          ru > 100 && ru > hy * 5,
          `contents labels: ru ${ru}, hy ${hy}`,
        );
      },
    );
  },
);

test("display titles name the act itself, not an amending act or a stray prefix", () => {
  const ix = JSON.parse(
    readFileSync(
      new URL("../../public/data/titles.json", import.meta.url),
      "utf8",
    ),
  ) as { titles: Record<string, Record<string, string>> };
  assert.equal(ix.titles["143723"].ru, "КОНСТИТУЦИЯ РЕСПУБЛИКИ АРМЕНИЯ");
  for (const [id, t] of Object.entries(ix.titles))
    assert.ok(!/^ЗАКОН РА .*КОДЕКС/.test(t.ru ?? ""), `${id}: ${t.ru}`);
});
