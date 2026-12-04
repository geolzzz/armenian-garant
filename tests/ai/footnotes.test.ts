// fix-review-01, A2: footnotes point at norm addresses; numbers are given at display time by
// first appearance, and the list of norms follows the same order.
//   node --test --experimental-strip-types tests/ai/footnotes.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  claimsOf,
  dropClaim,
  legacyToAddress,
  normOrder,
  renderMarkers,
  sentences,
} from "../../lib/ai/markers.ts";

const A9 = "218933:art9:p1"; // registration is fully electronic
const A27 = "218933:art27:p3"; // the application is deemed submitted…
const A8 = "218933:art27:p8";

describe("numbering by first appearance", () => {
  it("the first footnote is [1] and the list follows the text", () => {
    // The model listed the norms in another order than it uses them: numbers can no longer shift.
    const known = [A27, A8, A9];
    const short = `Да, онлайн [[${A9}]].`;
    const full = `Процессы полностью электронны [[${A9}]]. Заявление считается поданным [[${A27}]]. Выписка приходит по почте [[${A8}]].`;
    const order = normOrder([short, full], known);
    assert.deepEqual(order, [A9, A27, A8]);
    assert.equal(renderMarkers(short, order), "Да, онлайн [1].");
    assert.equal(
      renderMarkers(full, order),
      "Процессы полностью электронны [1]. Заявление считается поданным [2]. Выписка приходит по почте [3].",
    );
  });

  it("a norm no text refers to goes to the end; an unknown address disappears", () => {
    const order = normOrder([`Текст [[${A27}]] и [[999:art1:p1]].`], [A9, A27]);
    assert.deepEqual(order, [A27, A9]);
    assert.equal(renderMarkers(`Текст [[${A27}]] и [[999:art1:p1]].`, order), "Текст [1] и.");
  });

  it("old numbered markers are read through the stored list", () => {
    assert.equal(legacyToAddress("Факт [2], ещё [1].", [A9, A27]), `Факт [[${A27}]], ещё [[${A9}]].`);
  });
});

describe("statement - norm pairs", () => {
  it("splits sentences, also at the Armenian full stop and a colon", () => {
    assert.deepEqual(sentences(`Ա [[${A9}]]: Բ [[${A27}]]։ Գ.`), [`Ա [[${A9}]]:`, `Բ [[${A27}]]։`, "Գ."]);
  });

  it("pairs every footnote with its sentence, without markers", () => {
    const c = claimsOf([`Процессы электронны [[${A9}]]. Пошлина не взимается [[${A27}]][[${A9}]].`]);
    assert.deepEqual(
      c.map((x) => [x.sentence, x.address]),
      [
        ["Процессы электронны.", A9],
        ["Пошлина не взимается.", A27],
        ["Пошлина не взимается.", A9],
      ],
    );
  });

  it("removes a rejected footnote from its sentence only", () => {
    const t = `Процессы электронны [[${A9}]]. Пошлина не взимается [[${A9}]].`;
    const [, second] = claimsOf([t]);
    assert.equal(dropClaim(t, second.raw, A9), `Процессы электронны [[${A9}]]. Пошлина не взимается.`);
  });
});
