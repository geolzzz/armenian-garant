// Text normalisation and stemming shared by the index and the queries (server only: the
// Snowball stemmers are large). Armenian uses our own suffix rules, tuned on legal texts.
import snowballDefault, * as snowballModule from "snowball-stemmers";

// The bundler gives the default export; plain Node with tsx (scripts/db/index_search.mts) gives
// the CommonJS module itself.
const snowball =
  snowballDefault ?? (snowballModule as unknown as typeof snowballDefault);

const ru = snowball.newStemmer("russian");
const en = snowball.newStemmer("english");

const ARMENIAN = /[Ա-֏]/;
const CYRILLIC = /[Ѐ-ӿ]/;

export type Script = "hy" | "ru" | "en" | "num";

export function scriptOf(token: string): Script {
  if (/^\d/.test(token)) return "num";
  if (ARMENIAN.test(token)) return "hy";
  if (CYRILLIC.test(token)) return "ru";
  return "en";
}

/** NFC, lower case, «և» → «եւ», «ё» → «е», Armenian punctuation inside words dropped. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/և/g, "եւ")
    .replace(/ё/g, "е")
    .replace(/[՛-՟­]/g, ""); // ՛ ՜ ՞ ՟ accents and soft hyphen
}

const TOKEN = /[\p{L}\p{N}]+(?:[.\-][\p{N}]+)*/gu;

export function tokenize(s: string): string[] {
  return normalizeText(s).match(TOKEN) ?? [];
}

// ---------------------------------------------------------------- Armenian

const HY_DERIV: [RegExp, string][] = [
  // -ություն family (nominative, genitive -ության, instrumental -ությամբ, plural ...)
  [
    /ություն(?:ների|ներից|ներով|ներում|ներին|ները|ներն|ներ|ից|ում|ով|ը|ն|ի)?$/u,
    "ությ",
  ],
  [/ությ(?:ան|ամբ)$/u, "ությ"],
];

const HY_SUFFIXES = [
  "ներից",
  "ներով",
  "ներում",
  "ներին",
  "ների",
  "ները",
  "ներն",
  "ներ",
  "երից",
  "երով",
  "երում",
  "երին",
  "երի",
  "երը",
  "երն",
  // verbal nouns: որոշում / որոշման / որոշմամբ all reduce to որոշ
  "մամբ",
  "ման",
  "ից",
  "ով",
  "ում",
  "ին",
  "ի",
  "ը",
];

/** Words in -գիր(ք) drop the vowel when inflected: պայմանագիր → պայմանագրի, օրենսգիրք → օրենսգրքի. */
const HY_REDUCE = /գիր(ք?)$/u;

export function stemHy(word: string): string {
  let w = word;
  for (const [re, to] of HY_DERIV) {
    if (re.test(w) && w.replace(re, to).length >= 3) {
      w = w.replace(re, to);
      return w.replace(HY_REDUCE, "գր$1");
    }
  }
  for (const suf of HY_SUFFIXES) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  // որոշումները → որոշում → որոշ (plural stripped first, then the verbal-noun ending)
  if (w !== word && w.endsWith("ում") && w.length - 3 >= 3) w = w.slice(0, -3);
  return w.replace(HY_REDUCE, "գր$1");
}

// ---------------------------------------------------------------- all languages

const STOP = new Set([
  // ru
  "и",
  "в",
  "во",
  "на",
  "по",
  "о",
  "об",
  "от",
  "до",
  "за",
  "из",
  "к",
  "ко",
  "с",
  "со",
  "у",
  "не",
  "ли",
  "а",
  "но",
  "или",
  "что",
  "как",
  "какой",
  "какая",
  "какие",
  "каков",
  "это",
  "для",
  "при",
  "же",
  "бы",
  "ли",
  "ее",
  "его",
  "их",
  "мне",
  "можно",
  "нужно",
  "ли",
  // en
  "the",
  "a",
  "an",
  "of",
  "and",
  "or",
  "to",
  "in",
  "on",
  "for",
  "by",
  "with",
  "is",
  "are",
  "be",
  "what",
  "how",
  "can",
  "do",
  "does",
  // hy
  "եւ",
  "ու",
  "է",
  "են",
  "էր",
  "որ",
  "ինչ",
  "ինչպես",
  "ինչպե",
  "համար",
  "կամ",
  "այդ",
  "այս",
  "իր",
  "նրա",
  "մասին",
  "հետ",
  "կողմից",
  "ըստ",
]);

export function isStop(token: string): boolean {
  return STOP.has(token);
}

export function stem(token: string): string {
  switch (scriptOf(token)) {
    case "hy":
      return stemHy(token);
    case "ru":
      return ru.stem(token);
    case "en":
      return en.stem(token);
    default:
      return token;
  }
}

/** Index/query terms: tokens without stop words, stemmed. */
export function terms(s: string): string[] {
  return tokenize(s)
    .filter((t) => !isStop(t))
    .map(stem)
    .filter(Boolean);
}
