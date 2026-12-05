// Titles of acts for display (fix-review-01, B1). No imports: the tests run this file with Node.
//
// ARLIS titles are upper-case ("ՀՀ ԱՇԽԱՏԱՆՔԱՅԻՆ ՕՐԵՆՍԳԻՐՔ", "ЗАКОН РА ОБ ИСПОЛНИТЕЛЬНОМ
// ПРОИЗВОДСТВЕ"). They are stored as they are and only shown in normal case: the first word and
// proper names capitalised, abbreviations (ՀՀ, РА, НДС) and act numbers kept.

type L = "hy" | "ru" | "en";

const STATE = [
  /^ՀՀ\s+/u,
  /^ՀԱՅԱՍՏԱՆԻ\s+ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ\s+/u,
  /^Հայաստանի\s+Հանրապետության\s+/u,
  /^ЗАКОН\s+РА\s+(?=.*КОДЕКС)/iu,
  /\s+РЕСПУБЛИКИ\s+АРМЕНИЯ(?=\s|$)/iu,
  /\s+РА(?=\s|$)/u,
  /\s+КОНСТИТУЦИОННЫЙ\s+ЗАКОН$/iu,
  /\s+OF\s+THE\s+REPUBLIC\s+OF\s+ARMENIA$/iu,
  /^THE\s+/iu,
];

/** Abbreviations kept in capitals. */
const ABBR = new Set([
  "ՀՀ", "ՀՕ", "ԱԱՀ", "ԵԱՏՄ", "ԱՊՀ", "ՀԴՄ", "ՊԵԿ", "ՄԱԿ",
  "РА", "РФ", "НДС", "ЕАЭС", "СНГ", "ООН", "ККМ", "ГК", "ТК", "НК",
  "RA", "VAT", "EAEU", "CIS", "UN", "USA", "EU",
]);

/** Stems of proper names written with a capital letter in running text. */
const PROPER = [
  /^(Հայաստան|Հանրապետ|Երևան|Սահմանադր|Արցախ|Ազգային ժողով)/u,
  /^(Армени|Республик|Ереван|Конституци|Национальн(ое|ого|ым) Собрани|Арцах|Евразийск)/u,
  /^(Armenia|Republic|Yerevan|Constitution|National|Assembly|Eurasian)/u,
];

/** English words left in lower case inside a title. */
const SMALL_EN = new Set(["of", "the", "and", "on", "in", "for", "to", "a", "an", "or", "by", "with", "at", "from"]);

const LETTER = /\p{L}/u;
const isUpper = (s: string) => s === s.toLocaleUpperCase() && s !== s.toLocaleLowerCase();
const cap = (w: string) => w.charAt(0).toLocaleUpperCase() + w.slice(1);

/** True when the title has letters and none of them is lower-case. */
export function isAllCaps(title: string): boolean {
  const letters = [...title].filter((c) => LETTER.test(c)).join("");
  return letters.length > 2 && isUpper(letters);
}

/**
 * Normal case for a title written in capitals; a title that already has lower-case letters is
 * returned unchanged. `lang` decides the style: sentence case for Armenian and Russian, title case
 * for English ("Civil Code of the Republic of Armenia").
 */
export function displayCase(title: string, lang: L): string {
  let s = title.trim().replace(/\s+/g, " ");
  // ARLIS names translated codes "ЗАКОН РА НАЛОГОВЫЙ КОДЕКС": shown as "Налоговый кодекс РА".
  s = s.replace(/^ЗАКОН РА (.+КОДЕКС)$/u, "$1 РА");
  if (!isAllCaps(s)) return s;
  const tokens = s.split(/(\s+|[«»"„“”()])/u);
  let first = true;
  let afterQuote = false;
  const out: string[] = [];
  for (const tok of tokens) {
    if (!tok || /^\s+$/.test(tok)) {
      out.push(tok);
      continue;
    }
    if (/^[«"„“(]$/.test(tok)) {
      afterQuote = tok !== "(";
      out.push(tok);
      continue;
    }
    if (/^[»”)]$/.test(tok)) {
      out.push(tok);
      continue;
    }
    // keep: abbreviations, act numbers (ՀՕ-239-Ն), Roman numerals, words with digits
    const bare = tok.replace(/[.,:;]+$/, "");
    const keep =
      ABBR.has(bare) ||
      /\d/.test(tok) ||
      /^(?=[IVXLC])(C[D]|D?C{0,3})(X[CL]|L?X{0,3})(I[XV]|V?I{0,3})$/.test(bare) ||
      /^[N№]$/.test(bare) ||
      (/^[\p{Lu}]{1,4}-/u.test(tok) && /-/.test(tok));
    let w = keep ? tok : tok.toLocaleLowerCase();
    if (!keep) {
      const proper = PROPER.some((re) => re.test(cap(w)));
      const en = lang === "en" && !SMALL_EN.has(w.replace(/[.,:;]+$/, ""));
      if (first || afterQuote || proper || en) w = cap(w);
    }
    out.push(w);
    // "ԳԼՈՒԽ 1. ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ": a heading starts again after its number
    first = /^[\dIVXLC.]+[.:]$/.test(tok);
    afterQuote = false;
  }
  return out.join("");
}

/** Compact title for tiles: without the state's name, in normal case. */
export function shortTitle(title: string, lang?: L): string {
  let s = title.trim();
  for (const re of STATE) s = s.replace(re, "");
  const l: L = lang ?? (/[Ա-և]/u.test(s) ? "hy" : /[А-яЁё]/u.test(s) ? "ru" : "en");
  return displayCase(s, l);
}

export interface TitleSet {
  hy?: string;
  ru?: string;
  en?: string;
  /** Translations that are machine translations (titles of AI-translated acts). */
  ai?: L[];
}

export interface LocalTitle {
  /** The title to show, in normal case. */
  text: string;
  /** Language of `text`. */
  lang: L;
  /** The Armenian title (normal case) when `text` is a translation; for a small subtitle. */
  original?: string;
  /** No title in the interface language: the Armenian original is shown. */
  untranslated: boolean;
  /** The title comes from a machine translation. */
  ai: boolean;
}

/** The title of an act in the interface language, or the Armenian original marked untranslated. */
export function localTitle(titles: TitleSet, locale: L, fallback = ""): LocalTitle {
  const hy = titles.hy ?? fallback;
  const tr = locale === "hy" ? undefined : titles[locale];
  if (tr)
    return {
      text: displayCase(tr, locale),
      lang: locale,
      original: hy ? displayCase(hy, "hy") : undefined,
      untranslated: false,
      ai: titles.ai?.includes(locale) ?? false,
    };
  return { text: displayCase(hy, "hy"), lang: "hy", untranslated: locale !== "hy", ai: false };
}

/** A journal or bookmark entry: titles stored with it, shown in the interface language. */
export function entryTitle(
  e: { title: string; lang: string; titles?: TitleSet },
  locale: L,
): LocalTitle {
  if (e.lang === "hy") return localTitle({ ...e.titles, hy: e.title }, locale);
  const lang = (["hy", "ru", "en"].includes(e.lang) ? e.lang : "hy") as L;
  return { text: displayCase(e.title, lang), lang, untranslated: false, ai: false };
}
