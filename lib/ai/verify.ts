// The check every citation passes before a user sees it (CLAUDE.md rule 1):
//   1. the address exists in the base;
//   2. the quote is, after normalising spaces, quotes and dashes, a verbatim part of that norm's
//      text (a quote cut with "…" must match fragment by fragment, in order);
//   3. the act and this edition of it are in force, and the address is the original (Armenian)
//      text, not a translation.
// Citations that fail are dropped, and their markers are taken out of the explanation.
import { parseAddress } from "../data/address";
import type { Act } from "../data/types";
import { inForce, normText } from "./norms";

/** Comparison form: NFC, one spelling of և and of each punctuation mark, one kind of space. */
export function normalizeForQuote(s: string): string {
  return (
    s
      .normalize("NFC")
      .replace(/և/g, "եւ")
      // Armenian punctuation is typed both ways in the sources: full stop ։ or :, comma ՝ or `.
      .replace(/։/g, ":")
      .replace(/[՝´]/g, "`")
      .replace(/․/g, ".")
      // Emphasis, exclamation and question marks sit inside the word; a copy often drops them.
      .replace(/[՛՜՞]/g, "")
      .replace(/[«»“”„‚"‘’'՚]/g, '"')
      .replace(/[‐‑‒–—―֊]/g, "-")
      .replace(/[  -​ ]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Shortest quote (and fragment of a cut quote) that counts as a citation, in characters. */
const MIN_QUOTE = 12;

export function quoteMatches(quote: string, text: string): boolean {
  const hay = normalizeForQuote(text);
  const fragments = normalizeForQuote(quote)
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((f) => f.replace(/^[\s"]+|[\s"]+$/g, ""))
    .filter(Boolean);
  if (!fragments.length || fragments.some((f) => f.length < MIN_QUOTE))
    return false;
  let at = 0;
  for (const f of fragments) {
    const i = hay.indexOf(f, at);
    if (i < 0) return false;
    at = i + f.length;
  }
  return true;
}

export type RejectReason = "address" | "quote" | "not_in_force" | "translation";

export interface CheckedCitation {
  /** Number of the citation in the model's answer (1-based). */
  n: number;
  address: string;
  quote: string;
  act: Act;
  article: string;
  part?: string;
  point?: string;
}

export interface VerifyResult {
  kept: CheckedCitation[];
  rejected: { n: number; address: string; reason: RejectReason }[];
}

export async function verifyCitations(
  citations: { address: string; quote: string }[],
  loadAct: (id: number) => Promise<Act | null>,
  today: string,
): Promise<VerifyResult> {
  const kept: CheckedCitation[] = [];
  const rejected: VerifyResult["rejected"] = [];
  const seen = new Set<string>();
  for (const [i, c] of citations.entries()) {
    const n = i + 1;
    const address = c.address.trim();
    const a = parseAddress(address);
    const act = a?.article ? await loadAct(a.arlisId) : null;
    const text =
      act && a?.article ? normText(act, a.article, a.part, a.point) : null;
    if (!a?.article || !act || text === null) {
      rejected.push({ n, address, reason: "address" });
      continue;
    }
    // Quotes are checked against the original: a translation may lag behind the edition in force.
    if (act.lang !== "hy" && act.original_id !== act.arlis_id) {
      rejected.push({ n, address, reason: "translation" });
      continue;
    }
    if (!inForce(act, today)) {
      rejected.push({ n, address, reason: "not_in_force" });
      continue;
    }
    if (!quoteMatches(c.quote, text)) {
      rejected.push({ n, address, reason: "quote" });
      continue;
    }
    const key = `${address}|${normalizeForQuote(c.quote)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({
      n,
      address,
      quote: c.quote.replace(/\s+/g, " ").trim(),
      act,
      article: a.article,
      part: a.part,
      point: a.point,
    });
  }
  return { kept, rejected };
}

/**
 * Renumbers the markers of an explanation after the check: [3] becomes [2] when citation 2 was
 * dropped, markers of dropped citations disappear.
 */
export function renumberMarkers(text: string, keptOld: number[]): string {
  const map = new Map(keptOld.map((old, i) => [old, i + 1]));
  return text
    .replace(/\[(\d+)\]/g, (_, d: string) => {
      const n = map.get(Number(d));
      return n ? `[${n}]` : "";
    })
    .replace(/ +([.,;:])/g, "$1")
    .replace(/ {2,}/g, " ");
}
