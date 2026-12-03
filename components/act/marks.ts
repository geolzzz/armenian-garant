"use client";

// "My marks": passages of an act highlighted in one of six colours, with an optional note.
// A mark is kept as character offsets inside one norm (part, point or article), counting only
// the norm's own text (labels, counters and plaques are left out), so it survives a re-render.
import { readStore, writeStore } from "@/lib/client/local-store";

export const MARK_COLORS = [
  "yellow",
  "green",
  "blue",
  "pink",
  "orange",
  "violet",
] as const;
export type MarkColor = (typeof MARK_COLORS)[number];

export interface Mark {
  id: string;
  anchor: string;
  start: number;
  end: number;
  text: string;
  color: MarkColor;
  note: string;
  at: string;
}

export const marksKey = (actId: number) => `marks:${actId}`;
export const EMPTY: Mark[] = [];

export function saveMarks(actId: number, marks: Mark[]) {
  writeStore(marksKey(actId), marks);
}

export function getMarks(actId: number): Mark[] {
  return readStore<Mark[]>(marksKey(actId), EMPTY);
}

/** Text nodes of a norm that belong to its text. */
function textNodes(root: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest("[data-norm-skip]")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** Offsets of a selection range inside the norm that holds it, or null. */
export function rangeToMark(
  range: Range,
): Pick<Mark, "anchor" | "start" | "end" | "text"> | null {
  const common =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  const norm = common?.closest<HTMLElement>("[data-norm][id]");
  if (!norm || !norm.closest("#act-text")) return null;
  let pos = 0;
  let start = -1;
  let end = -1;
  for (const t of textNodes(norm)) {
    const len = t.data.length;
    if (start < 0 && range.intersectsNode(t))
      start = pos + (t === range.startContainer ? range.startOffset : 0);
    if (range.intersectsNode(t))
      end = pos + (t === range.endContainer ? range.endOffset : len);
    pos += len;
  }
  if (start < 0 || end <= start) return null;
  const text = range.toString().replace(/\s+/g, " ").trim();
  return text ? { anchor: norm.id, start, end, text } : null;
}

/** The DOM range of a stored mark, if its norm is in the page. */
export function markToRange(m: Mark): Range | null {
  const norm = document.getElementById(m.anchor);
  if (!norm) return null;
  const range = document.createRange();
  let pos = 0;
  let started = false;
  for (const t of textNodes(norm)) {
    const len = t.data.length;
    if (!started && m.start <= pos + len) {
      range.setStart(t, Math.max(0, m.start - pos));
      started = true;
    }
    if (started && m.end <= pos + len) {
      range.setEnd(t, Math.max(0, m.end - pos));
      return range;
    }
    pos += len;
  }
  return null;
}
