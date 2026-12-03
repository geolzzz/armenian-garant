// Interprets references typed by people: act numbers (ՀՕ-239-Ն, ЗР-239, HO-239-N), code
// abbreviations and names, article / part / point numbers in hy, ru and en, and dates.
// Pure and small, so the in-document search can use it in the browser too.
import { CODES } from "./codes";

export interface Citation {
  /** Base act id of a recognised code. */
  codeBase?: number;
  /** Normalised act number, e.g. "ՀՕ-239-Ն"; strict=false when the -Ն suffix was not typed. */
  actNumber?: { value: string; strict: boolean };
  article?: string;
  part?: string;
  point?: string;
  /** ISO date found in the query. */
  date?: string;
  /** Words left after removing what was recognised. */
  rest: string;
}

const lower = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/և/g, "եւ").replace(/ё/g, "е");

// ՀՕ / ЗР / ZR / HO / ХО + number + optional Ն / Н / N
const ACT_NUMBER =
  /(?:^|[^\p{L}])(հօ|зр|zr|ho|хо)\s*[-‐–—]?\s*(\d{1,4})(?:\s*[-‐–—]\s*(ն|н|n)(?=[^\p{L}\d]|$)|(?=[^\p{L}\d]|$))/iu;

const ARTICLE_WORD =
  "(?:статья|статьи|статье|статью|статей|ст|հոդված(?:ի|ում|ը)?|հոդ|հ|article|art|section|sec)";
const PART_WORD =
  "(?:часть|части|частью|ч|մաս(?:ի|ը|ում)?|մ|part|para|paragraph|p)";
const POINT_WORD =
  "(?:пункт|пункта|пункте|подпункт|пп|п|կետ(?:ի|ը|ում)?|կ|point|pt|item|subparagraph)";
const NUM = "(\\d{1,4}(?:\\.\\d{1,3})?)";

const ARTICLE = new RegExp(
  `(?:^|[^\\p{L}])${ARTICLE_WORD}\\.?\\s*${NUM}`,
  "iu",
);
const PART = new RegExp(`(?:^|[^\\p{L}])${PART_WORD}\\.?\\s*(\\d{1,3})`, "iu");
const POINT = new RegExp(
  `(?:^|[^\\p{L}])${POINT_WORD}\\.?\\s*(\\d{1,3})`,
  "iu",
);
// Number first: «15-րդ հոդված», «2-րդ մասի», «15 статья», «15th article».
const ORD = "(?:-?(?:րդ|ին|я|ая|й|th|st|nd|rd))?";
const ARTICLE_REV = new RegExp(
  `(?:^|[^\\p{L}\\d])${NUM}${ORD}\\s*${ARTICLE_WORD}(?![\\p{L}])`,
  "iu",
);
const PART_REV = new RegExp(
  `(?:^|[^\\p{L}\\d])(\\d{1,3})${ORD}\\s*${PART_WORD}(?![\\p{L}])`,
  "iu",
);
const POINT_REV = new RegExp(
  `(?:^|[^\\p{L}\\d])(\\d{1,3})${ORD}\\s*${POINT_WORD}(?![\\p{L}])`,
  "iu",
);
const DATE = /(?:^|\D)(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/;

function cut(s: string, m: RegExpMatchArray): string {
  return (s.slice(0, m.index!) + " " + s.slice(m.index! + m[0].length))
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeActNumber(raw: string): string {
  const m = lower(raw).match(
    /(հօ|зр|zr|ho|хо|но|нo|hо)\s*[-‐–—]?\s*(\d{1,4})(?:\s*[-‐–—]\s*(ն|н|n))?/u,
  );
  if (!m) return raw.trim().toUpperCase();
  return `ՀՕ-${m[2]}${m[3] ? "-Ն" : ""}`;
}

/** Matches a code abbreviation as a whole word, or a code name by word prefixes. */
export function findCode(
  s: string,
): { base: number; start: number; end: number } | null {
  const words = [...s.matchAll(/[\p{L}-]+/gu)];
  // Abbreviations: «гк», «ГК РА», «ՔՕ», «CC».
  for (const w of words) {
    const code = CODES.find((c) => c.abbr.includes(w[0]));
    if (code)
      return { base: code.base, start: w.index!, end: w.index! + w[0].length };
  }
  // Names: every word of the name appears in order, each as a prefix (inflection tolerant).
  let best: { base: number; start: number; end: number; len: number } | null =
    null;
  for (const code of CODES) {
    for (const name of code.names) {
      const parts = name
        .split(/\s+/)
        .map((p) => p.slice(0, Math.max(4, p.length - 3)));
      let i = 0;
      let start = -1;
      let end = -1;
      for (const w of words) {
        if (
          i < parts.length &&
          w[0].startsWith(parts[i].replace(/գիր(ք?)$/u, "գ"))
        ) {
          if (i === 0) start = w.index!;
          end = w.index! + w[0].length;
          i++;
        } else if (i > 0 && i < parts.length) {
          i = 0;
        }
      }
      if (i === parts.length && (!best || parts.length > best.len))
        best = { base: code.base, start, end, len: parts.length };
    }
  }
  return best;
}

export function parseCitation(query: string): Citation {
  let s = lower(query)
    .replace(/[«»"“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const out: Citation = { rest: "" };

  const num = s.match(ACT_NUMBER);
  if (num) {
    out.actNumber = {
      value: `ՀՕ-${num[2]}${num[3] ? "-Ն" : ""}`,
      strict: !!num[3],
    };
    s = cut(s, num);
  }
  const date = s.match(DATE);
  if (date) {
    out.date = `${date[3]}-${date[2].padStart(2, "0")}-${date[1].padStart(2, "0")}`;
    s = cut(s, date);
  }
  // With ordinals («15-րդ հոդվածի 2-րդ մաս») the number comes first; try that form first.
  const ordinal = /\d-?(?:րդ|я|ая|й|th)(?![\p{L}])/u.test(s);
  const first = (fwd: RegExp, rev: RegExp) =>
    ordinal ? (s.match(rev) ?? s.match(fwd)) : (s.match(fwd) ?? s.match(rev));
  const art = first(ARTICLE, ARTICLE_REV);
  if (art) {
    out.article = art[1];
    s = cut(s, art);
  }
  const part = first(PART, PART_REV);
  if (part && out.article) {
    out.part = part[1];
    s = cut(s, part);
  }
  const point = first(POINT, POINT_REV);
  if (point && out.article) {
    out.point = point[1];
    s = cut(s, point);
  }
  const code = findCode(s);
  if (code) {
    out.codeBase = code.base;
    s = (s.slice(0, code.start) + " " + s.slice(code.end))
      .replace(/\s+/g, " ")
      .trim();
    s = s.replace(/(?:^|\s)(ра|ՀՀ|հհ|ra)(?=\s|$)/giu, " ").trim();
    // «ГК 15», «15 ГК», «ГК 15.1 2» — a bare number next to a code is the article (then the part).
    if (!out.article) {
      const bare = s.match(
        /^(\d{1,4}(?:\.\d{1,3})?)(?:\s+(\d{1,3}))?(?:\s+(\d{1,3}))?$/,
      );
      if (bare) {
        out.article = bare[1];
        if (bare[2]) out.part = bare[2];
        if (bare[3]) out.point = bare[3];
        s = "";
      }
    }
  }
  out.rest = s.replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "");
  return out;
}

/** In-document jump: «15», «15.2», «ст 15 ч 2 п 3», «հոդված 15 մաս 2», «art 15 p 2». */
export function parseJump(
  query: string,
): { article: string; part?: string; point?: string } | null {
  const q = lower(query).trim();
  const bare = q.match(
    /^(\d{1,4}(?:\.\d{1,3})?)(?:\s*[,\s]\s*(\d{1,3}))?(?:\s*[,\s]\s*(\d{1,3}))?$/,
  );
  if (bare) return { article: bare[1], part: bare[2], point: bare[3] };
  const c = parseCitation(q);
  if (c.article && !c.rest)
    return { article: c.article, part: c.part, point: c.point };
  return null;
}

/** Fragment id of a norm on the act page (matches the anchors rendered by ActText). */
export function normAnchor(
  article: string,
  part?: string,
  point?: string,
): string {
  return `art-${article}${part ? `-p${part}` : ""}${part && point ? `-pt${point}` : ""}`;
}
