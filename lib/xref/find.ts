// Finds references inside legal texts: "статьей 272 настоящего Кодекса", "пункт 1 статьи 417",
// "частью 3 настоящей статьи", "սույն օրենսգրքի 818 հոդվածի 1-ին և 2-րդ կետերով",
// "«Սնանկության մասին» օրենքի 15-րդ հոդված", "Article 15 of this Code", act numbers
// ("16.12.16 ՀՕ-10-Ն", "НО-324-N от 4 мая 2018"). Pure: resolve.ts turns refs into links.
import type { Lang } from "../data/types";
import { findCode, normalizeActNumber } from "../search/citation";

/** Which act a reference points to. */
export type Target =
  | { kind: "self" }
  | { kind: "code"; base: number }
  | { kind: "law"; title: string }
  | { kind: "number"; ref: ActNumberRef }
  | { kind: "external" };

/**
 * Words used for the levels below an article. "part" is always a part; "punkt" (пункт, կետ,
 * point/paragraph) is a part in older codes and a point in newer ones; "sub" is one level lower.
 */
export type LevelWord = "part" | "punkt" | "sub";

export interface NormRef {
  type: "norm";
  start: number;
  end: number;
  /** Absent for "this article" references. */
  article?: string;
  levels: { n: string; w: LevelWord }[];
  target: Target;
  /** The text did not name the act; "self" was assumed. */
  implicit?: boolean;
}

export interface ActNumberRef {
  type: "act";
  start: number;
  end: number;
  number: string;
  year?: number;
  date?: string;
}

export type Ref = NormRef | ActNumberRef;

const N = String.raw`\d{1,4}(?:\.\d{1,3})*`;
const NUM_RE = /\d{1,4}(?:\.\d{1,3})*/g;

// ------------------------------------------------------------------ patterns

const RU_LIST = `${N}(?:\\s*(?:-|–|,|и|или)\\s*${N})*`;
const RU_ART = String.raw`(?:стат(?:ья|ьи|ье|ью|ьей|ьёй|ьям|ьях|ьями|ей)|ст\.)`;
// Client documents abbreviate: "ч. 2 ст. 15", "п. 3", "пп. 1".
const RU_PART = String.raw`(?:част(?:ь|и|ью|ям|ях|ями|ей)|ч\.)`;
const RU_PT = String.raw`(?:(?:под)?пункт(?:а|у|ом|е|ы|ов|ам|ах|ами)?|подп\.|пп\.|п\.)`;
const RU_MAIN = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<pt>${RU_PT})\\s*(?<ptn>${RU_LIST})\\s+)?(?:(?<pa>${RU_PART})\\s*(?<pan>${RU_LIST})\\s+)?(?<ar>${RU_ART})\\s*(?<arn>${RU_LIST})(?![\\d])`,
  "giud",
);
const RU_SELF = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<pt>${RU_PT})\\s+(?<ptn>${RU_LIST})\\s+)?(?<pa>${RU_PART}|${RU_PT})\\s+(?<pan>${RU_LIST})\\s+настоящей\\s+статьи`,
  "giud",
);

const HY_ORD = String.raw`(?:-?(?:ին|րդ))?`;
const HY_N = `${N}${HY_ORD}`;
const HY_LIST = `${HY_N}(?:\\s*(?:,|և|եւ|ու|կամ|-|–)\\s*${HY_N})*`;
const HY_PART = String.raw`մաս\p{L}*`;
const HY_PT = String.raw`(?:ենթա)?կետ\p{L}*`;
const HY_MAIN = new RegExp(
  `(?<![\\p{L}\\d.])(?<arn>${HY_LIST})\\s*(?<ar>հոդված\\p{L}*)(?:\\s+(?<pan>${HY_LIST})\\s*(?<pa>${HY_PART}|${HY_PT}))?(?:\\s+(?<ptn>${HY_LIST})\\s*(?<pt>${HY_PT}))?`,
  "giud",
);
const HY_WORD_FIRST = new RegExp(
  `(?<![\\p{L}])(?<ar>հոդված(?:ներ)?)\\s+(?<arn>${HY_LIST})(?![\\p{L}\\d])(?!\\s*(?:${HY_PART}|${HY_PT}))`,
  "giud",
);
const HY_SELF = new RegExp(
  `սույն\\s+հոդվածի\\s+(?<pan>${HY_LIST})\\s*(?<pa>${HY_PART}|${HY_PT})(?:\\s+(?<ptn>${HY_LIST})\\s*(?<pt>${HY_PT}))?`,
  "giud",
);

const EN_LIST = `${N}(?:\\s*(?:-|–|,|and|or)\\s*${N})*`;
const EN_SUB = String.raw`(?:sub-?points?|sub-?paragraphs?|clauses?)`;
const EN_PT = String.raw`(?:points?|paragraphs?)`;
const EN_PART = String.raw`parts?`;
const EN_MAIN = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<pt>${EN_SUB}|${EN_PT})\\s+(?<ptn>${EN_LIST})\\s+of\\s+)?(?:(?<pa>${EN_PART}|${EN_PT})\\s+(?<pan>${EN_LIST})\\s+of\\s+)?(?<ar>Articles?|Art\\.)\\s*(?<arn>${EN_LIST})(?![\\d])`,
  "giud",
);
const EN_SELF = new RegExp(
  `(?<![\\p{L}\\d])(?:(?<pt>${EN_SUB}|${EN_PT})\\s+(?<ptn>${EN_LIST})\\s+of\\s+)?(?<pa>${EN_PART}|${EN_PT})\\s+(?<pan>${EN_LIST})\\s+of\\s+this\\s+Article`,
  "giud",
);

const ACT_NUM =
  /(?<![\p{L}\d])(?:ՀՕ|ՀO|HO|HО|НО|НO|ХО|ЗР|ZR)\s*[-‐–]\s*\d{1,4}(?:\s*[-‐–]\s*[ՆNН])?(?![\p{L}\d])/gu;

// ------------------------------------------------------------------ helpers

function levelWord(lang: Lang, word: string): LevelWord {
  const w = word.toLowerCase();
  if (lang === "hy")
    return w.startsWith("մաս")
      ? "part"
      : w.startsWith("ենթա")
        ? "sub"
        : "punkt";
  if (lang === "ru")
    return w.startsWith("част") || w === "ч."
      ? "part"
      : w.startsWith("под") || w === "пп."
        ? "sub"
        : "punkt";
  return w.startsWith("part")
    ? "part"
    : /^(sub|clause)/.test(w)
      ? "sub"
      : "punkt";
}

/** Numbers of a list group with their offsets in the text. */
function numbersOf(text: string, span: [number, number] | undefined) {
  if (!span) return [];
  const out: { n: string; start: number; end: number }[] = [];
  for (const m of text.slice(span[0], span[1]).matchAll(NUM_RE))
    out.push({
      n: m[0],
      start: span[0] + m.index!,
      end: span[0] + m.index! + m[0].length,
    });
  return out;
}

type Groups = Partial<
  Record<"ar" | "arn" | "pa" | "pan" | "pt" | "ptn", [number, number]>
>;

/**
 * One reference per number when a level lists several ("статьях 1067-1069", "1-ին և 2-րդ
 * կետերով"); a single reference over the whole phrase otherwise.
 */
function emit(
  text: string,
  lang: Lang,
  m: RegExpExecArray,
  found: Target | null,
  self: boolean,
  out: NormRef[],
) {
  const target: Target = found ?? { kind: "self" };
  const implicit = !found;
  const g = (m.indices!.groups ?? {}) as Groups;
  const arts = numbersOf(text, g.arn);
  const parts = numbersOf(text, g.pan);
  const points = numbersOf(text, g.ptn);
  const word = (k: "pa" | "pt") => {
    const s = m.groups?.[k];
    return s ? levelWord(lang, s) : undefined;
  };
  const pw = word("pa");
  const ptw = word("pt");
  // Level order in the text: ru/en name the deepest level first, hy the article first.
  const levelsFor = (pi: number, pti: number) => {
    const lv: { n: string; w: LevelWord }[] = [];
    if (parts[pi] && pw) lv.push({ n: parts[pi].n, w: pw });
    if (points[pti] && ptw) lv.push({ n: points[pti].n, w: ptw });
    return lv;
  };
  const base = { type: "norm" as const, target, implicit };
  const start = m.index;
  const end = m.index + m[0].length;

  const multi =
    arts.length > 1
      ? "art"
      : parts.length > 1
        ? "part"
        : points.length > 1
          ? "point"
          : null;
  if (!multi) {
    out.push({
      ...base,
      start,
      end,
      article: self ? undefined : arts[0]?.n,
      levels: levelsFor(0, 0),
    });
    return;
  }
  const list = multi === "art" ? arts : multi === "part" ? parts : points;
  // A list below the article ("пунктами 1 и 2 статьи 237", "404 հոդվածի 1-ին և 2-րդ կետերում"):
  // the article words link to the article, each listed number to its own norm.
  if (multi !== "art" && g.ar && g.arn && !self) {
    const a0 = Math.min(g.ar[0], g.arn[0]);
    const a1 = Math.max(g.ar[1], g.arn[1]);
    out.push({ ...base, start: a0, end: a1, article: arts[0]?.n, levels: [] });
  }
  // "4-րդ մասի 2-րդ, 3-րդ կետերով", "пунктами 2 и 3 части 4": the part words link to the part.
  if (multi === "point" && parts.length === 1 && g.pa && g.pan && pw) {
    out.push({
      ...base,
      start: Math.min(g.pa[0], g.pan[0]),
      end: Math.max(g.pa[1], g.pan[1]),
      article: self ? undefined : arts[0]?.n,
      levels: [{ n: parts[0].n, w: pw }],
    });
  }
  list.forEach((x, i) => {
    out.push({
      ...base,
      start: x.start,
      end: x.end,
      article: self ? undefined : multi === "art" ? x.n : arts[0]?.n,
      levels: levelsFor(multi === "part" ? i : 0, multi === "point" ? i : 0),
    });
  });
  out.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------------ targets

function targetAfterRu(after: string): Target | null {
  if (/^\s*(?:,\s*)?(?:настоящ|данн)(?:его|ей|их|ого)\s/i.test(after))
    return { kind: "self" };
  if (/^\s*Конституции/.test(after)) return { kind: "code", base: 102510 };
  const byNumber = after.match(
    /^\s*(?:Закона|закона)\s+(?:РА\s+)?(?=(?:ՀՕ|HO|НО|ХО|ЗР)\s*-)/,
  );
  if (byNumber) {
    const num = actNumbers(
      after.slice(byNumber[0].length, byNumber[0].length + 60),
    )[0];
    if (num?.start === 0) return { kind: "number", ref: num };
  }
  const law = after.match(
    /^\s*(?:Закона|закона)\s+(?:РА\s+|Республики\s+Армения\s+)?(?:от\s+[^«"“]{0,40})?[«"“]([^»"”]{3,200})[»"”]/,
  );
  if (law) return { kind: "law", title: law[1] };
  const code = after.match(/^\s*((?:[\p{L}-]+\s+){0,5}?кодекса)/iu);
  if (code) {
    const c = findCode(code[1].toLowerCase());
    return c ? { kind: "code", base: c.base } : { kind: "external" };
  }
  // "ст. 15 ГК РА", "статьи 8 ТК"
  const abbr = after.match(/^\s*(?:,\s*)?([А-ЯЁ][А-ЯЁа-яё]{1,5})(?![\p{L}])/u);
  if (abbr) {
    const c = findCode(abbr[1].toLowerCase());
    if (c) return { kind: "code", base: c.base };
  }
  if (
    /^\s*(?:Закона|закона|Кодекса|Конвенции|Постановлени|постановлени|Указа|указа|Решени|решени|Договора|Положени|Регламента|приложени)/.test(
      after,
    )
  )
    return { kind: "external" };
  return null;
}

function targetAfterEn(after: string): Target | null {
  if (
    /^\s+of\s+(?:this|the\s+present)\s+(?:Code|Law|Decision|Regulation)/i.test(
      after,
    )
  )
    return { kind: "self" };
  if (/^\s+of\s+the\s+Constitution/i.test(after))
    return { kind: "code", base: 102510 };
  const law = after.match(
    /^\s+of\s+the\s+(?:RA\s+)?Law\s+(?:of\s+the\s+(?:Republic\s+of\s+Armenia|RA)\s+)?["“«]([^"”»]{3,200})["”»]/i,
  );
  if (law) return { kind: "law", title: law[1] };
  const code = after.match(/^\s+of\s+the\s+((?:[\p{L}-]+\s+){0,5}?Code)\b/iu);
  if (code) {
    const c = findCode(code[1].toLowerCase());
    return c ? { kind: "code", base: c.base } : { kind: "external" };
  }
  // "Art. 15 CC RA", "Article 8 LC"
  const abbr = after.match(/^\s*(?:of\s+(?:the\s+)?)?(?:RA\s+)?([A-Z][A-Za-z]{1,4})(?![\p{L}])/u);
  if (abbr) {
    const c = findCode(abbr[1].toLowerCase());
    if (c) return { kind: "code", base: c.base };
  }
  if (/^\s+of\s+(?:the\s+)?[A-Z]/.test(after)) return { kind: "external" };
  return null;
}

function targetBeforeHy(before: string): Target | null {
  if (
    /սույն\s+(?:օրենսգրքի|օրենքի|որոշման|կանոնադրության|հրամանի|կարգի|կանոնակարգի)\s*$/i.test(
      before,
    )
  )
    return { kind: "self" };
  if (/Սահմանադրության\s*$/i.test(before))
    return { kind: "code", base: 102510 };
  const byNumber = before.match(
    /((?:ՀՕ|HO)\s*-\s*\d{1,4}(?:\s*-\s*Ն)?)\s+օրենքի\s*$/u,
  );
  if (byNumber) {
    const at = before.length - byNumber[0].length;
    const num = actNumbers(before).find((r) => r.start === at);
    if (num) return { kind: "number", ref: num };
  }
  const law = before.match(
    /«([^»]{3,200})»\s*(?:(?:ՀՀ|Հայաստանի\s+Հանրապետության)\s+)?(?:սահմանադրական\s+)?օրենքի\s*$/,
  );
  if (law) return { kind: "law", title: law[1] };
  const code = before.match(/((?:[\p{L}]+\s+){0,5}օրենսգրքի)\s*$/u);
  if (code) {
    const c = findCode(code[1].toLowerCase());
    return c ? { kind: "code", base: c.base } : { kind: "external" };
  }
  // "ՀՀ ՔՕ 15-րդ հոդված", "ԱՕ-ի 8-րդ հոդվածի"
  const abbr = before.match(/(?<![\p{L}])([Ա-Ֆ]{2,5})(?:-ի)?\s*$/u);
  if (abbr) {
    const c = findCode(abbr[1].toLowerCase());
    if (c) return { kind: "code", base: c.base };
  }
  if (
    /(?:օրենքի|որոշման|հրամանի|կոնվենցիայի|պայմանագրի|որոշմամբ|հավելվածի|կանոնակարգի)\s*$/.test(
      before,
    )
  )
    return { kind: "external" };
  return null;
}

// ------------------------------------------------------------------ act numbers

const MONTHS: Record<string, number> = {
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

function actNumbers(text: string): ActNumberRef[] {
  const out: ActNumberRef[] = [];
  for (const m of text.matchAll(ACT_NUM)) {
    const start = m.index!;
    const end = start + m[0].length;
    const before = text.slice(Math.max(0, start - 60), start);
    const after = text.slice(end, end + 50);
    let date: string | undefined;
    let year: number | undefined;
    const dmy = before.match(
      /(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*(?:թ\.?|года|г\.)?\s*(?:,\s*)?(?:№|N)?\s*$/u,
    );
    // "от 3 апреля 2002 года ЗР-320", "от 26 декабря 2002 г. № ЗР-515-Н"
    const ruBefore = before.match(
      /(\d{1,2})\s+(\p{L}+)\s+((?:19|20)\d{2})\s*(?:года|г\.)?\s*(?:№|N)?\s*$/u,
    );
    const ruDate = after.match(
      /^\s*(?:от|of)\s*(\d{1,2})\s+(\p{L}+)\s+((?:19|20)\d{2})/u,
    );
    const numDate = after.match(
      /^\s*(?:от\s+)?(\d{1,2})\.(\d{1,2})\.((?:19|20)\d{2})/u,
    );
    if (dmy) {
      const y =
        dmy[3].length === 2
          ? (Number(dmy[3]) > 50 ? 1900 : 2000) + Number(dmy[3])
          : Number(dmy[3]);
      year = y;
      date = `${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    } else if (ruBefore && MONTHS[ruBefore[2].toLowerCase()]) {
      year = Number(ruBefore[3]);
      date = `${year}-${String(MONTHS[ruBefore[2].toLowerCase()]).padStart(2, "0")}-${ruBefore[1].padStart(2, "0")}`;
    } else if (ruDate && MONTHS[ruDate[2].toLowerCase()]) {
      year = Number(ruDate[3]);
      date = `${year}-${String(MONTHS[ruDate[2].toLowerCase()]).padStart(2, "0")}-${ruDate[1].padStart(2, "0")}`;
    } else if (numDate) {
      year = Number(numDate[3]);
      date = `${year}-${numDate[2].padStart(2, "0")}-${numDate[1].padStart(2, "0")}`;
    } else {
      const y =
        before.match(/((?:19|20)\d{2})\s*թվականի[^()։]{0,40}$/u) ??
        after.match(/^[^.;()։]{0,40}?((?:19|20)\d{2})/u);
      if (y) year = Number(y[1]);
    }
    out.push({
      type: "act",
      start,
      end,
      number: normalizeActNumber(m[0]),
      year,
      date,
    });
  }
  return out;
}

// ------------------------------------------------------------------ main

/** All references in one paragraph, in order, without overlaps. */
export function findRefs(text: string, lang: Lang): Ref[] {
  const found: NormRef[] = [];
  const run = (
    re: RegExp,
    self: boolean,
    targetOf: (m: RegExpExecArray) => Target | null,
  ) => {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text))
      emit(text, lang, m, targetOf(m), self, found);
  };
  const after = (m: RegExpExecArray) =>
    text.slice(m.index + m[0].length, m.index + m[0].length + 160);
  const before = (m: RegExpExecArray) =>
    text.slice(Math.max(0, m.index - 160), m.index);

  if (lang === "ru") {
    run(RU_SELF, true, () => ({ kind: "self" }));
    run(RU_MAIN, false, (m) => targetAfterRu(after(m)));
  } else if (lang === "en") {
    run(EN_SELF, true, () => ({ kind: "self" }));
    run(EN_MAIN, false, (m) => targetAfterEn(after(m)));
  } else {
    run(HY_SELF, true, () => ({ kind: "self" }));
    run(HY_MAIN, false, (m) => targetBeforeHy(before(m)));
    run(HY_WORD_FIRST, false, (m) => targetBeforeHy(before(m)));
  }

  // Leftmost wins; on a tie the longer one.
  const all: Ref[] = [...found, ...actNumbers(text)].sort(
    (a, b) => a.start - b.start || b.end - a.end,
  );
  const out: Ref[] = [];
  let lastEnd = -1;
  for (const r of all) {
    if (r.start < lastEnd) continue;
    out.push(r);
    lastEnd = r.end;
  }

  // An act named once for a list: before it in hy («… օրենսգրքի 616 հոդվածի …, 617 հոդվածով»),
  // after it in ru/en ("статьи 15 и 16 Гражданского кодекса"). A reference whose act was assumed
  // takes the act of its neighbour when only separators stand between them.
  const SEP = /^[\s,]*(?:և|եւ|ու|կամ|и|или|and|or)?[\s,]*$/u;
  const norms = out.filter(
    (r): r is NormRef => r.type === "norm" && !!r.article,
  );
  if (lang === "hy")
    for (let i = 1; i < norms.length; i++) {
      const prev = norms[i - 1];
      const cur = norms[i];
      const gap = text.slice(prev.end, cur.start);
      if (
        cur.implicit &&
        !prev.implicit &&
        prev.target.kind !== "self" &&
        (SEP.test(gap) ||
          (/^[^։.;«»()]{0,40}$/u.test(gap) && !/սույն/u.test(gap)))
      ) {
        cur.target = prev.target;
        cur.implicit = false;
      }
    }
  else
    for (let i = norms.length - 2; i >= 0; i--) {
      const cur = norms[i];
      const next = norms[i + 1];
      if (
        cur.implicit &&
        !next.implicit &&
        next.target.kind !== "self" &&
        SEP.test(text.slice(cur.end, next.start))
      ) {
        cur.target = next.target;
        cur.implicit = false;
      }
    }
  return out;
}
