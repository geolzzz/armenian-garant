// The check every citation passes before a user sees it (CLAUDE.md rule 1):
//   1. the address exists in the base;
//   2. the quote is, after normalising spaces, quotes and dashes, a verbatim part of that norm's
//      text (a quote cut with "…" must match fragment by fragment, in order);
//      (a whole quote with a few one-letter slips is replaced by the exact span, see repairQuote);
//   3. the act and this edition of it are in force, and the address is the original (Armenian)
//      text, not a translation.
// Citations that fail are dropped, and their markers are taken out of the explanation.
import { parseAddress } from "../data/address";
import type { Act } from "../data/types";
import { inForce, normText } from "./norms";
import { claimsOf, dropClaim, type Claim } from "./markers";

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
    // Punctuation at the end of a cut quote is not part of the norm's wording ("…, " -> ":").
    .map((f) => f.replace(/^[\s"]+|[\s":;,.`]+$/g, ""))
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

/** Levenshtein distance, stopping early once it exceeds `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * A model sometimes "corrects" the spelling of a source while copying it (հնգօրյա → հինգօրյա).
 * When a whole (not cut) quote differs from a span of the norm only by such slips — same number
 * of words, at most one word in ten differs, by one letter (two in words longer than six letters),
 * every word with a digit is identical and no word differs only by the negation չ- — the quote is replaced by that span of the norm.
 * What the user sees is still the verbatim text of the base; anything looser is rejected.
 */
export function repairQuote(quote: string, text: string): string | null {
  const q = normalizeForQuote(quote).replace(/^[\s"]+|[\s"]+$/g, "");
  if (q.length < MIN_QUOTE || /\.\.\.|…/.test(q)) return null;
  const qw = q.split(" ");
  const tw = text.replace(/\s+/g, " ").trim().split(" ");
  const tn = tw.map(normalizeForQuote);
  if (qw.length < 3 || qw.length > tw.length) return null;
  const allowed = Math.max(1, Math.floor(qw.length / 10));
  for (let s = 0; s + qw.length <= tw.length; s++) {
    let diff = 0;
    for (let k = 0; k < qw.length && diff <= allowed; k++) {
      const a = qw[k];
      const b = tn[s + k];
      if (a === b) continue;
      // The first and last word of the span may carry punctuation the quote dropped.
      const strip = (w: string) => w.replace(/^["(]+|[":;,.)`]+$/g, "");
      if ((k === 0 || k === qw.length - 1) && strip(a) === strip(b)) continue;
      // Digits and the negation prefix չ- change the meaning, never a slip.
      if (
        /\d/.test(a) ||
        /\d/.test(b) ||
        a.replace(/^չ/, "") === b.replace(/^չ/, "")
      ) {
        diff = allowed + 1;
        break;
      }
      const max = Math.max(a.length, b.length) > 6 ? 2 : 1;
      if (editDistance(a, b, max) > max) {
        diff = allowed + 1;
        break;
      }
      diff++;
    }
    if (diff <= allowed) return tw.slice(s, s + qw.length).join(" ");
  }
  return null;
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
    let quote = c.quote;
    if (!quoteMatches(quote, text)) {
      const fixed = repairQuote(quote, text);
      if (!fixed) {
        rejected.push({ n, address, reason: "quote" });
        continue;
      }
      quote = fixed;
    }
    const key = `${address}|${normalizeForQuote(quote)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({
      n,
      address,
      quote: quote.replace(/\s+/g, " ").trim(),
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

// ---------- fix-review-01, A2: footnote markers by address and the "statement — norm" check ----------

export {
  claimsOf,
  keepMarkers,
  legacyToAddress,
  normOrder,
  renderMarkers,
} from "./markers";

export interface FootnoteVerdict {
  text: number;
  raw: string;
  sentence: string;
  address: string;
  verdict: "yes" | "partial" | "no";
  why: string;
}

/**
 * The second check of an answer: every sentence with a footnote is judged by a reviewer model
 * (`judge`) against the norm of the footnote. "no" removes that footnote from that sentence.
 * `checked` is false when the reviewer could not be asked: then the answer must not be shown as
 * having its footnotes checked. The first check (the quote exists in the norm) is verifyCitations.
 */
export async function checkFootnotes(
  texts: string[],
  judge: (claims: Claim[]) => Promise<FootnoteVerdict[] | null>,
): Promise<{ texts: string[]; checked: boolean; removed: FootnoteVerdict[]; verdicts: FootnoteVerdict[] }> {
  const verdicts = await judge(claimsOf(texts));
  if (!verdicts) return { texts, checked: false, removed: [], verdicts: [] };
  const out = [...texts];
  const removed = verdicts.filter((v) => v.verdict === "no");
  for (const v of removed) out[v.text] = dropClaim(out[v.text], v.raw, v.address);
  return { texts: out, checked: true, removed, verdicts };
}
