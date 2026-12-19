// fix-review-01, A1: every text field of an AI answer is in the language of the question.
// Unit part: the language detector. Live part (when ASK_SERVER is set): 15 questions, 5 per
// language, sent to /api/ask of a running server.
//   node --test --experimental-strip-types tests/ai/language.test.ts
//   ASK_SERVER=http://localhost:3124 node --test --experimental-strip-types tests/ai/language.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLang, isInLang, wrongLangFields, type TextLang } from "../../lib/ai/lang.ts";

describe("language detector", () => {
  it("detects the question language", () => {
    assert.equal(detectLang("Какой минимальный ежегодный отпуск по Трудовому кодексу?"), "ru");
    assert.equal(detectLang("Որքա՞ն է նվազագույն ամենամյա արձակուրդը"), "hy");
    assert.equal(detectLang("What is the minimum annual leave under the Labour Code?"), "en");
  });

  it("does not count quotes of norms and addresses", () => {
    const ru =
      "Согласно норме, «Աշխատողին տրվում է ամենամյա նվազագույն արձակուրդ՝ քսան աշխատանքային օր» [1] (227661:art159:p1).";
    assert.ok(isInLang(ru, "ru"));
  });

  it("catches an Armenian answer to a Russian question", () => {
    const hy = "Նվազագույն ամենամյա արձակուրդը հնգօրյա աշխատանքային շաբաթվա դեպքում քսան աշխատանքային օր է։";
    assert.equal(isInLang(hy, "ru"), false);
    assert.deepEqual(wrongLangFields({ short: hy, explanation: "Ответ по-русски, всё верно.", caveats: [hy] }, "ru"), [
      "short",
      "caveats",
    ]);
  });

  it("catches mixed scripts in one field", () => {
    assert.equal(isInLang("Սա սահմանում է, что изменения устава вступают в силу с момента регистрации", "hy"), false);
  });
});

const SERVER = process.env.ASK_SERVER;
const QUESTIONS: [TextLang, string][] = [
  ["ru", "Какой минимальный ежегодный отпуск по Трудовому кодексу?"],
  ["ru", "Какой срок исковой давности по гражданским делам в Армении?"],
  ["ru", "За какой срок работник должен предупредить работодателя об увольнении по собственному желанию?"],
  ["ru", "Какова ставка налога на прибыль в Армении?"],
  ["ru", "В какой срок можно обжаловать решение суда первой инстанции?"],
  ["hy", "Որքա՞ն է նվազագույն ամենամյա արձակուրդի տևողությունը"],
  ["hy", "Որքա՞ն է հայցային վաղեմության ընդհանուր ժամկետը"],
  ["hy", "Ինչպե՞ս է լուծվում աշխատանքային պայմանագիրը աշխատողի նախաձեռնությամբ"],
  ["hy", "Ո՞րն է շահութահարկի դրույքաչափը"],
  ["hy", "Ի՞նչ ժամկետում կարելի է բողոքարկել առաջին ատյանի դատարանի վճիռը"],
  ["en", "What is the minimum annual leave under the Labour Code of Armenia?"],
  ["en", "What is the general limitation period for civil claims in Armenia?"],
  ["en", "How much notice must an employee give to resign in Armenia?"],
  ["en", "What is the profit tax rate in Armenia?"],
  ["en", "What is the deadline to appeal a first instance court judgment?"],
];

async function ask(question: string, locale: TextLang) {
  const res = await fetch(`${SERVER}/api/ask`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question, locale }),
  });
  const text = await res.text();
  for (const line of text.trim().split("\n").reverse()) {
    const e = JSON.parse(line);
    if (e.t === "done") return e.answer;
    if (e.t === "error") throw new Error(`error ${e.code}`);
  }
  throw new Error("no answer");
}

describe("answers of the AI lawyer", { skip: SERVER ? false : "ASK_SERVER is not set" }, () => {
  for (const [lang, q] of QUESTIONS) {
    it(`${lang}: ${q}`, { timeout: 300_000 }, async () => {
      assert.equal(detectLang(q), lang);
      const a = await ask(q, lang);
      assert.equal(a.lang, lang);
      assert.deepEqual(wrongLangFields(a, lang), [], `fields not in ${lang}`);
      assert.ok(!a.langMismatch);
    });
  }
});
