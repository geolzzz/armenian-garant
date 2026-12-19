// Rules of the AI translation (fix-review-01 C1): which glossary terms it may use, what its
// output must keep. No imports: tests run it with Node.
//
// A term is marked disputed for review with reasons: "en_ai" (the English equivalent was made by
// a model), "ru_variants" (the official translations use several Russian words), "not_in_source"
// (the Armenian term was not found in the text it came from). Before, any reason shut the term
// out of every direction, so 5 335 of 6 392 terms never reached a translation, among them
// գործատու = работодатель. Now a reason shuts it out only where it applies.

type L = "hy" | "ru" | "en";

export interface GlossaryTerm {
  hy: string;
  ru: string;
  en: string;
  disputed?: boolean;
  review?: string[];
}

export function usableFor(t: GlossaryTerm, from: L, to: L): boolean {
  if (!t[from] || !t[to]) return false;
  if (!t.review) return !t.disputed;
  const uses = (l: L) => from === l || to === l;
  return !t.review.some(
    (r) =>
      r === "not_in_source" ||
      (r === "en_ai" && uses("en")) ||
      (r === "ru_variants" && uses("ru")) ||
      !["not_in_source", "en_ai", "ru_variants"].includes(r),
  );
}

/**
 * The translation is written in the target language's script only: no Cyrillic in Armenian
 * ("Սրոկի порушуман դեպքում" came back from both models of the chain), no Armenian in Russian or
 * English. Latin is allowed everywhere (act numbers HO-239-N, abbreviations).
 */
export function scriptKept(to: L, text: string): boolean {
  if (to === "hy") return !/[А-яЁёІіЇїЄє]/u.test(text);
  return !/[Ա-և]/u.test(text);
}
