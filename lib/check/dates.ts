// The date of a client's document, read from its text: contracts and claims put it in the header
// ("г. Ереван «12» марта 2021 г.", "Երևան, 2021 թվականի մարտի 12", "12.03.2021"). Pure.

const RU_MONTHS: Record<string, number> = {
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
};
const HY_MONTHS: Record<string, number> = {
  հունվարի: 1,
  փետրվարի: 2,
  մարտի: 3,
  ապրիլի: 4,
  մայիսի: 5,
  հունիսի: 6,
  հուլիսի: 7,
  օգոստոսի: 8,
  սեպտեմբերի: 9,
  հոկտեմբերի: 10,
  նոյեմբերի: 11,
  դեկտեմբերի: 12,
};
const EN_MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const iso = (y: number, m: number, d: number) =>
  y >= 1991 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;

const PATTERNS: ((s: string) => { at: number; date: string | null }[])[] = [
  // 12.03.2021, 12/03/2021
  (s) =>
    [...s.matchAll(/(?<!\d)(\d{1,2})[./](\d{1,2})[./]((?:19|20)\d{2})(?!\d)/g)].map(
      (m) => ({ at: m.index!, date: iso(+m[3], +m[2], +m[1]) }),
    ),
  // «12» марта 2021, 12 марта 2021 г.
  (s) =>
    [...s.matchAll(/[«"]?(\d{1,2})[»"]?\s+(\p{L}+)\s+((?:19|20)\d{2})/gu)].map(
      (m) => {
        const mon =
          RU_MONTHS[m[2].toLowerCase()] ??
          HY_MONTHS[m[2].toLowerCase()] ??
          EN_MONTHS[m[2].toLowerCase()];
        return { at: m.index!, date: mon ? iso(+m[3], mon, +m[1]) : null };
      },
    ),
  // 2021 թվականի մարտի 12, 2021թ. մարտի «12»
  (s) =>
    [
      ...s.matchAll(
        /((?:19|20)\d{2})\s*(?:թվականի|թ\.)\s+(\p{L}+)\s+[«"]?(\d{1,2})/gu,
      ),
    ].map((m) => {
      const mon = HY_MONTHS[m[2].toLowerCase()];
      return { at: m.index!, date: mon ? iso(+m[1], mon, +m[3]) : null };
    }),
  // March 12, 2021
  (s) =>
    [...s.matchAll(/(\p{L}+)\s+(\d{1,2}),\s*((?:19|20)\d{2})/gu)].map((m) => {
      const mon = EN_MONTHS[m[1].toLowerCase()];
      return { at: m.index!, date: mon ? iso(+m[3], mon, +m[2]) : null };
    }),
];

/**
 * The first date in the header of the document (its first lines), else null. Dates inside the
 * body are mostly dates of laws and events, so they are not taken.
 */
export function documentDate(paragraphs: string[]): string | null {
  const head = paragraphs.slice(0, 12).join("\n").slice(0, 1500);
  const found = PATTERNS.flatMap((p) => p(head)).filter(
    (x): x is { at: number; date: string } => !!x.date,
  );
  // A date right after "от"/"of"/"N" in a law citation is not the document's own.
  const own = found.filter(
    (x) => !/(?:закон\p{L}*|օրենք\p{L}*|law)[^\n]{0,60}$/iu.test(head.slice(Math.max(0, x.at - 80), x.at)),
  );
  own.sort((a, b) => a.at - b.at);
  return own[0]?.date ?? null;
}
