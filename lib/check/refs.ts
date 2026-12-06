// References to the law of the Republic of Armenia inside a client's document (step 13): the
// recogniser of acts (lib/xref/find.ts) applied paragraph by paragraph, plus references to a
// whole law by its title. Unlike inside an act, a reference that names no act ("статья 5
// настоящего договора") points into the document itself and is skipped. Pure.
import type { Lang } from "../data/types";
import { findRefs, type LevelWord, type Target } from "../xref/find";

export interface DocRef {
  para: number;
  start: number;
  end: number;
  text: string;
  level: "norm" | "act";
  article?: string;
  levels: { n: string; w: LevelWord }[];
  target: Exclude<Target, { kind: "self" }>;
}

/** Language of a paragraph by its letters; Armenian when there are none. */
export function paragraphLang(s: string): Lang {
  let hy = 0;
  let ru = 0;
  let en = 0;
  for (const ch of s) {
    if (ch >= "Ա" && ch <= "֏") hy++;
    else if (ch >= "Ѐ" && ch <= "ӿ") ru++;
    else if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) en++;
  }
  if (ru > hy && ru >= en) return "ru";
  if (en > hy && en > ru) return "en";
  return "hy";
}

// A reference to some act we could not identify counts only if a law or code is named near it;
// otherwise it is "article 5 of the Contract" and not a norm of law at all.
const LEGAL_NEAR =
  /закон|кодекс|конституц|постановлени|указ|law|code|constitution|օրենք|օրենսգ|սահմանադր|որոշ/iu;

const LAW_TITLE: Record<Lang, RegExp> = {
  ru: /Закон(?:а|ом|у|е)?\s+(?:РА|Республики\s+Армения)\s*(?:от\s+[^«"“\n]{0,40}?)?\s*[«"“]([^»"”\n]{3,200})[»"”]/gu,
  hy: /«([^»\n]{3,200})»\s*(?:(?:ՀՀ|Հայաստանի\s+Հանրապետության)\s+)?(?:սահմանադրական\s+)?օրենք\p{L}*/gu,
  en: /(?:RA\s+)?Law\s+(?:of\s+the\s+(?:Republic\s+of\s+Armenia|RA)\s+)?(?:on\s+)?["“«]([^"”»\n]{3,200})["”»]/gu,
};

export function findDocRefs(paragraphs: string[]): DocRef[] {
  const out: DocRef[] = [];
  paragraphs.forEach((text, para) => {
    const lang = paragraphLang(text);
    const mine: DocRef[] = [];
    for (const r of findRefs(text, lang)) {
      if (r.type === "act") {
        mine.push({
          para,
          start: r.start,
          end: r.end,
          text: text.slice(r.start, r.end),
          level: "act",
          levels: [],
          target: { kind: "number", ref: r },
        });
        continue;
      }
      if (r.implicit || r.target.kind === "self") continue;
      if (r.target.kind === "external") {
        const near =
          lang === "hy"
            ? text.slice(Math.max(0, r.start - 60), r.start)
            : text.slice(r.end, r.end + 60);
        if (!LEGAL_NEAR.test(near)) continue;
      }
      mine.push({
        para,
        start: r.start,
        end: r.end,
        text: text.slice(r.start, r.end),
        level: "norm",
        article: r.article,
        levels: r.levels,
        target: r.target,
      });
    }
    // A law named by its title without an article: the act itself is checked.
    const re = LAW_TITLE[lang];
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (mine.some((r) => r.start < end && start < r.end)) continue;
      // "статьи 9 Закона РА «О …»": the title belongs to the norm right before it.
      if (mine.some((r) => r.level === "norm" && r.end <= start && /^\s*$/.test(text.slice(r.end, start)))) continue;
      mine.push({
        para,
        start,
        end,
        text: m[0],
        level: "act",
        levels: [],
        target: { kind: "law", title: m[1] },
      });
    }
    // "Закон РА «О …» от 26.12.2002 ЗР-515-Н": the number names the act more exactly than the
    // title (titles of replaced laws are reused), so the title gives way to it.
    const numbers = mine.filter((r) => r.level === "act" && r.target.kind === "number");
    // «… մասին» ՀՀ օրենքի 8-րդ հոդված, ՀՕ-320 օրենքի 37-րդ հոդված: the act named for a norm right
    // after (hy) or before it is that norm's act, not a reference of its own.
    const ofNorm = (r: DocRef) =>
      mine.some(
        (n) =>
          n.level === "norm" &&
          (n.target.kind === "law" || n.target.kind === "number") &&
          Math.max(n.start - r.end, r.start - n.end) < 15,
      );
    const kept = mine.filter(
      (r) =>
        !(
          r.level === "act" &&
          ((r.target.kind === "law" &&
            numbers.some((n) => Math.max(n.start - r.end, r.start - n.end) < 60)) ||
            ofNorm(r))
        ),
    );
    out.push(...kept.sort((a, b) => a.start - b.start));
  });
  return out;
}
