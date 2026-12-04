// Footnote markers of AI answers (fix-review-01, A2). The model marks a statement with the
// address of the norm it rests on, [[227661:art27:p3]]; the numbers [1], [2]… are given only
// when the answer is shown, in the order the norms first appear, and the list of norms is built
// in the same order. A number the model counted itself can no longer point at the wrong norm.
// No imports: the tests run this file directly with Node.

const MARKER = /\[\[\s*(\d+:art[^\]\s]+?)\s*\]\]/g;
const LEGACY = /\[(\d{1,3})\]/g;

/** Addresses of the markers of a text, in order (repeats kept). */
export function markerAddresses(text: string): string[] {
  return [...text.matchAll(MARKER)].map((m) => m[1]);
}

/** Old answers with numbered markers: [2] becomes [[address of the 2nd norm]]. */
export function legacyToAddress(text: string, addresses: string[]): string {
  return text.replace(LEGACY, (whole, d: string) => {
    const a = addresses[Number(d) - 1];
    return a ? `[[${a}]]` : whole;
  });
}

/**
 * Order of the norms as the reader meets them: first appearance in `texts` (short answer, full
 * answer, steps, caveats…), then the known norms no text refers to. Unknown addresses are ignored.
 */
export function normOrder(texts: string[], known: string[]): string[] {
  const set = new Set(known);
  const order: string[] = [];
  for (const t of texts)
    for (const a of markerAddresses(t))
      if (set.has(a) && !order.includes(a)) order.push(a);
  for (const a of known) if (!order.includes(a)) order.push(a);
  return order;
}

/** Tidies what a removed marker leaves behind: spaces before punctuation, double spaces. */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+([.,;:։!?)])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +$/gm, "");
}

/** [[address]] -> [n] by `order`; markers of addresses outside `order` disappear. */
export function renderMarkers(text: string, order: string[]): string {
  const num = new Map(order.map((a, i) => [a, i + 1]));
  return tidy(
    text
      .replace(MARKER, (_, a: string) => {
        const n = num.get(a);
        return n ? `[${n}]` : "";
      })
      // the same norm twice in a row: [2][2] -> [2]
      .replace(/(\[\d+\])(?:\s*\1)+/g, "$1"),
  );
}

/** Removes the markers of addresses that are not in `keep`. */
export function keepMarkers(text: string, keep: Set<string>): string {
  return tidy(text.replace(MARKER, (whole, a: string) => (keep.has(a) ? whole : "")));
}

export interface Claim {
  /** Index of the text in the list given to claimsOf. */
  text: number;
  /** The sentence as written, markers included (used to find it again). */
  raw: string;
  /** The sentence without markers: the statement a reviewer judges. */
  sentence: string;
  address: string;
}

/** Splits a text into sentences, keeping the markers that follow a full stop with its sentence. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    const parts = para.split(/(?<=[.!?։;:](?:\s*\[\[[^\]]+\]\])*)\s+(?=\S)/u);
    for (const p of parts) if (p.trim()) out.push(p.trim());
  }
  return out;
}

/** Every pair "sentence — norm it cites" of the given texts. */
export function claimsOf(texts: string[]): Claim[] {
  const out: Claim[] = [];
  texts.forEach((t, i) => {
    for (const raw of sentences(t)) {
      const addrs = [...new Set(markerAddresses(raw))];
      if (!addrs.length) continue;
      const sentence = tidy(raw.replace(MARKER, "")).trim();
      for (const address of addrs) out.push({ text: i, raw, sentence, address });
    }
  });
  return out;
}

/** Removes the marker of `address` from the sentence `raw` of the text (a claim the norm does not support). */
export function dropClaim(text: string, raw: string, address: string): string {
  const at = text.indexOf(raw);
  if (at < 0) return text;
  const esc = address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fixed = tidy(raw.replace(new RegExp(`\\[\\[\\s*${esc}\\s*\\]\\]`, "g"), ""));
  return text.slice(0, at) + fixed + text.slice(at + raw.length);
}
