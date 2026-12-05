// A change's description keeps its norm as [[act_id:artN]] (scripts/monitoring/detect_changes.py);
// the page shows it as a link labelled in the reader's language.

export type SummaryPiece = string | { actId: number; article: string };

const MARKER = /\[\[(\d+):art([\w.-]+)\]\]/g;

export function summaryPieces(text: string): SummaryPiece[] {
  const out: SummaryPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ actId: Number(m[1]), article: m[2] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
