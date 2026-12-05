// Language of a question and of the fields of an answer (fix-review-01, A1).
// No imports: the test runs this file directly with Node.

export type TextLang = "hy" | "ru" | "en";

export const LANG_NAME: Record<TextLang, string> = {
  hy: "Armenian",
  ru: "Russian",
  en: "English",
};

const ARM = /[Ա-Ֆա-և]/g;
const CYR = /[Ѐ-ӿ]/g;
const LAT = /[A-Za-z]/g;

/**
 * Text without what may stay in the original language: quotes of norms («…», "…", „…“),
 * norm addresses (233594:art15:p2), act numbers (ՀՕ-239-Ն) and footnote markers.
 */
function ownWords(text: string): string {
  return text
    .replace(/«[^»]*»/g, " ")
    .replace(/„[^“”]*[“”]/g, " ")
    .replace(/"[^"]{0,400}"/g, " ")
    .replace(/\[\[[^\]]*\]\]/g, " ")
    .replace(/\b\d+:art[\w.:-]+/g, " ")
    .replace(/[Ա-Ֆ]{1,4}-\d+(?:-[Ա-Ֆ])?/g, " ")
    .replace(/\[(?:\d+|P\d+)\]/g, " ");
}

function counts(text: string) {
  return {
    hy: (text.match(ARM) ?? []).length,
    ru: (text.match(CYR) ?? []).length,
    en: (text.match(LAT) ?? []).length,
  };
}

/** The language of a question: the script with the most letters (Armenian wins a tie). */
export function detectLang(text: string): TextLang {
  const c = counts(ownWords(text));
  return c.hy >= c.ru && c.hy >= c.en ? "hy" : c.ru >= c.en ? "ru" : "en";
}

/** Fewer letters than this cannot be judged (a number, an act name). */
const MIN_LETTERS = 12;
/** Share of the field's own letters that must be in the expected script. */
const MIN_SHARE = 0.6;

/** True when the field is written in `lang`, quotes and addresses aside. */
export function isInLang(text: string, lang: TextLang): boolean {
  const c = counts(ownWords(text));
  const total = c.hy + c.ru + c.en;
  if (total < MIN_LETTERS) return true;
  return c[lang] / total >= MIN_SHARE;
}

export interface AnswerText {
  short?: string;
  explanation?: string;
  caveats?: string[];
  missing?: string[];
  steps?: string[];
}

/** Fields of an answer that are not in `lang`; empty when all are. Quotes are never checked. */
export function wrongLangFields(a: AnswerText, lang: TextLang): string[] {
  const out: string[] = [];
  if (a.short && !isInLang(a.short, lang)) out.push("short");
  if (a.explanation && !isInLang(a.explanation, lang)) out.push("explanation");
  for (const k of ["caveats", "missing", "steps"] as const) {
    const list = a[k] ?? [];
    if (list.some((x) => !isInLang(x, lang))) out.push(k);
  }
  return out;
}

/** The hard rule for the system prompt. */
export function langRule(lang: TextLang, strict = false): string {
  const name = LANG_NAME[lang];
  const rule = `ANSWER LANGUAGE: ${name}. The question is in ${name}. Write every text field of the answer (short answer, explanation, caveats, what is missing, steps) in ${name}, even though the sources are in Armenian. Only quotes of norms stay in the original Armenian.`;
  return strict
    ? `${rule} Your previous answer was written in another language and was rejected: this time write in ${name} only.`
    : rule;
}
