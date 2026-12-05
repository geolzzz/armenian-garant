// C1: document translation. Unit: the glossary filter. Live (TRANSLATE_SERVER, a server with a
// model key): 2-3 paragraphs in each direction hy->ru, ru->hy, hy->en, with glossary terms.
// Live (TRANSLATE_OFF_SERVER, a server started without any key): users see "service temporarily
// unavailable", never a word about configuration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scriptKept, usableFor, type GlossaryTerm } from "../../lib/ai/translate-rules.ts";

const terms: GlossaryTerm[] = JSON.parse(readFileSync("glossary/terms.json", "utf-8")).terms;
const find = (hy: string) => terms.find((t) => t.hy === hy)!;

test("glossary: a doubt about English does not shut a term out of hy<->ru", () => {
  const t = find("գործատու");
  assert.ok(t.review?.includes("en_ai"));
  assert.ok(usableFor(t, "hy", "ru") && usableFor(t, "ru", "hy"));
  assert.ok(!usableFor(t, "hy", "en"));
  const ru = (f: "hy" | "ru", to: "hy" | "ru" | "en") => terms.filter((x) => usableFor(x, f, to)).length;
  assert.ok(ru("hy", "ru") > 4000, `hy->ru terms: ${ru("hy", "ru")}`);
  assert.ok(!usableFor({ hy: "ա", ru: "б", en: "c", disputed: true, review: ["not_in_source"] }, "hy", "ru"));
});

test("translation in the target script only", () => {
  assert.ok(!scriptKept("hy", "Սրոկի порушуман դեպքում"));
  assert.ok(scriptKept("hy", "ՀՕ-239-Ն (HO-239-N) օրենքի համաձայն"));
  assert.ok(!scriptKept("ru", "Работодатель (գործատու)"));
  assert.ok(scriptKept("en", "Law HO-239-N"));
});

const ON = process.env.TRANSLATE_SERVER;
const OFF = process.env.TRANSLATE_OFF_SERVER;

const CASES = [
  {
    to: "ru",
    text: [
      "1. Գործատուն պարտավոր է աշխատողի հետ կնքել գրավոր աշխատանքային պայմանագիր մինչև աշխատանքի ընդունվելը։",
      "2. Աշխատողն իրավունք ունի ամենամյա արձակուրդի, որի տևողությունը չի կարող պակաս լինել 20 աշխատանքային օրից։",
      "3. Գործատուն աշխատավարձը վճարում է ամիսը առնվազն մեկ անգամ։",
    ],
    script: /[А-яЁё]/,
    expect: [/работодател/i, /работник/i, /трудов\S* договор/i],
  },
  {
    to: "hy",
    text: [
      "1. Налогоплательщик обязан представить расчёт в налоговый орган не позднее 20-го числа месяца, следующего за отчётным.",
      "2. Работодатель удерживает подоходный налог из заработной платы работника.",
      "3. При нарушении срока налогоплательщик уплачивает пеню в размере 0,04 процента за каждый день просрочки.",
    ],
    script: /[Ա-և]/,
    expect: [/հարկ\s?վճարող/i, /գործատու/i, /աշխատող/i],
  },
  {
    to: "en",
    text: [
      "1. Վճռաբեկ բողոքը կարող է բերվել վերաքննիչ դատարանի որոշումն ուժի մեջ մտնելուց հետո երեք ամսվա ընթացքում։",
      "2. Կտակը պետք է կազմվի գրավոր և վավերացվի նոտարի կողմից։",
    ],
    script: /[A-Za-z]/,
    expect: [/cassation/i, /\bwill\b|testament/i, /notar/i],
  },
] as const;

async function translate(base: string, text: string, to: string) {
  const r = await fetch(`${base}/api/translate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, to }),
  });
  const events = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
  return { status: r.status, events };
}

for (const c of CASES)
  test(`live: ${c.to === "en" ? "hy->en" : c.to === "ru" ? "hy->ru" : "ru->hy"}`, { skip: !ON, timeout: 600_000 }, async () => {
    const { status, events } = await translate(ON!, c.text.join("\n"), c.to);
    assert.equal(status, 200);
    const done = events.find((e) => e.t === "done");
    assert.ok(done, JSON.stringify(events));
    const out = events.filter((e) => e.t === "chunk").map((e) => e.text).join("\n");
    console.log(`--- ${done.from}->${done.to}, glossary terms ${done.terms}\n${out}`);
    assert.ok(done.terms >= 2, `glossary terms used: ${done.terms}`);
    assert.ok(events.filter((e) => e.t === "chunk").every((e) => e.checked), "numbers changed");
    const letters = [...out].filter((ch) => /\p{L}/u.test(ch));
    const own = letters.filter((ch) => c.script.test(ch)).length;
    assert.ok(own / letters.length > 0.9, "translation not in the target language");
    for (const re of c.expect) assert.match(out, re);
  });

test("live: without a key users see 'service temporarily unavailable'", { skip: !OFF }, async () => {
  for (const [l, msg] of [["ru", "Сервис временно недоступен"], ["hy", "Ծառայությունը ժամանակավորապես անհասանելի է"], ["en", "The service is temporarily unavailable"]]) {
    const html = await (await fetch(`${OFF}/${l}/translate`)).text();
    assert.ok(html.includes(msg), `${l}: no "${msg}"`);
    assert.ok(!/не настроен|not configured|չի կարգավորված/i.test(html), `${l}: configuration wording shown`);
  }
  const { status, events } = await translate(OFF!, "Գործատուն պարտավոր է։", "ru");
  assert.equal(status, 503);
  assert.equal(events[0].code, "not_configured");
});
