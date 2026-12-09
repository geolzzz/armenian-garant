// A change's description keeps its norm as [[act_id:artN]] (scripts/monitoring/detect_changes.py);
// the page shows it as a link labelled in the reader's language. The model often writes the word
// itself ("Статья [[…:art106]]", "статьи 21 [[…:art21]]"): then the link is the bare number, or
// the number already written becomes the link, so the reader never sees "Статья ст. 106".

export type SummaryPiece =
  | string
  | {
      actId: number;
      article: string;
      /** full: "ст. 106"; number: "106" (the word is already in the text). */
      label: "full" | "number";
    };

const MARKER = /\[\[(\d+):art([\w.-]+)\]\]/g;
const WORD = /(?:стать[а-яё]*|ст\.|articles?|art\.|հոդված[ա-ֆ]*)\s*$/i;
// "статьи 21 [[…:art21]]", "Article 5 ([[…:art5]])": the same number right before the marker.
const SAME = (n: string) =>
  new RegExp(`(?<![\\d.])${n.replace(/\./g, "\\.")}\\s*\\(?\\s*$`);

export function summaryPieces(text: string): SummaryPiece[] {
  const out: SummaryPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER)) {
    let before = text.slice(last, m.index);
    const article = m[2];
    let label: "full" | "number" = "full";
    const same = before.match(SAME(article));
    if (same) {
      // the number is already written: it becomes the link
      before = before.slice(0, same.index);
      label = "number";
    } else if (WORD.test(before)) label = "number";
    // "статьи [[205]] и [[207]]": the second of a list goes without the word too
    else if (
      /^\s*(?:,|и|and|or|или|և|ու|կամ)\s*$/i.test(before) &&
      typeof out[out.length - 1] === "object" &&
      (out[out.length - 1] as { label: string }).label === "number"
    )
      label = "number";
    if (before) out.push(before);
    out.push({ actId: Number(m[1]), article, label });
    last = m.index! + m[0].length;
    // "([[…:art5]])" after a number: drop the empty brackets left behind
    if (same && text[last] === ")" && same[0].includes("(")) last += 1;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.filter((p) => p !== "");
}
