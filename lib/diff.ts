// Word-level difference of two texts (Myers' O(ND) algorithm) for the comparison of editions
// (step 08). Words, spaces and punctuation are separate tokens, so a changed figure or word is
// marked alone. A text rewritten completely (too many differences) comes out as one deletion and
// one insertion instead of a confetti of matches.

export type DiffOp = "eq" | "del" | "ins" | "gap";
export interface DiffPiece {
  op: DiffOp;
  text: string;
  /** For "gap": how many unchanged lines were left out. */
  lines?: number;
}

/**
 * The form two texts are compared in (fix-review-01, A5): spacing and typographic variants are
 * not changes. ARLIS writes the Armenian comma both as ՝ and as a backtick, quotes as «» or "",
 * and some editions have Latin look-alikes inside Armenian words (u for ս, o for օ).
 */
export function normalizeToken(t: string): string {
  if (/^\s+$/.test(t)) return " ";
  return t
    .replace(/[`'’‘]/g, "՝")
    .replace(/[„“”"«»]/g, "\"")
    .replace(/[–—−]/g, "-")
    .replace(/[\u00a0\u200b\u00ad]/g, "")
    .replace(/u(?=[\u0531-\u0587])|(?<=[\u0531-\u0587])u/g, "ս")
    .replace(/o(?=[\u0531-\u0587])|(?<=[\u0531-\u0587])o/g, "օ");
}

/** The whole text in compared form: equal here means "no change" for the comparison. */
export function normalizeText(s: string): string {
  return tokenize(s.trim()).map(normalizeToken).join("").replace(/ +/g, " ");
}

const MAX_D = 1200;

export function tokenize(s: string): string[] {
  return s.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];
}

function push(out: DiffPiece[], op: DiffOp, text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.op === op) last.text += text;
  else out.push({ op, text });
}

export function diffWords(a: string, b: string): DiffPiece[] {
  if (a === b) return a ? [{ op: "eq", text: a }] : [];
  // Tokens are matched in compared form; equal pieces are shown as the new text has them.
  const xs = tokenize(a);
  const ys = tokenize(b);
  const x = xs.map(normalizeToken);
  const y = ys.map(normalizeToken);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    endX--;
    endY--;
  }
  const out: DiffPiece[] = [];
  push(out, "eq", ys.slice(0, start).join(""));
  middle(x.slice(start, endX), y.slice(start, endY), out, xs.slice(start, endX), ys.slice(start, endY));
  push(out, "eq", ys.slice(endY).join(""));
  return out;
}

/** True when the pieces show something a reader can see as changed (not only spacing). */
export function hasVisibleChange(pieces: DiffPiece[]): boolean {
  return pieces.some((p) => (p.op === "del" || p.op === "ins") && /\S/.test(p.text));
}

/**
 * "Changes only" view: unchanged text is cut down to `ctx` lines around each change, with a
 * "gap" piece where lines were left out; a kept line farther than `maxChars` from the change is
 * trimmed too (an article paragraph can be a page long).
 */
export function withContext(pieces: DiffPiece[], ctx = 1, maxChars = 240): DiffPiece[] {
  if (!pieces.some((p) => p.op === "del" || p.op === "ins")) return pieces;
  const out: DiffPiece[] = [];
  // The line next to a change keeps up to 2 × maxChars, the farther ones up to maxChars.
  const headCut = (s: string, n = maxChars) =>
    s.length <= n ? s : "… " + s.slice(s.length - n).replace(/^\S*\s/, "");
  const tailCut = (s: string, n = maxChars) =>
    s.length <= n ? s : s.slice(0, n).replace(/\s\S*$/, "") + " …";
  const lead = (keep: string[]) =>
    keep.map((l, k) => headCut(l, k === keep.length - 1 ? 2 * maxChars : maxChars));
  const trail = (keep: string[]) =>
    keep.map((l, k) => tailCut(l, k === 0 ? 2 * maxChars : maxChars));
  pieces.forEach((p, i) => {
    if (p.op !== "eq") return out.push(p);
    const lines = p.text.split("\n");
    const first = i === 0;
    const last = i === pieces.length - 1;
    if (first) {
      // only the lines before the first change
      const keep = lines.slice(-1 - ctx);
      const dropped = lines.length - keep.length;
      if (dropped > 0) out.push({ op: "gap", text: "", lines: dropped });
      out.push({ op: "eq", text: lead(keep).join("\n") });
    } else if (last) {
      const keep = lines.slice(0, 1 + ctx);
      const dropped = lines.length - keep.length;
      out.push({ op: "eq", text: trail(keep).join("\n") });
      if (dropped > 0) out.push({ op: "gap", text: "", lines: dropped });
    } else if (lines.length > 2 * ctx + 2) {
      const head = lines.slice(0, 1 + ctx);
      const tail = lines.slice(-1 - ctx);
      out.push({ op: "eq", text: trail(head).join("\n") });
      out.push({ op: "gap", text: "", lines: lines.length - head.length - tail.length });
      out.push({ op: "eq", text: lead(tail).join("\n") });
    } else out.push(p);
  });
  return out;
}

function middle(
  x: string[],
  y: string[],
  out: DiffPiece[],
  xs: string[] = x,
  ys: string[] = y,
) {
  const n = x.length;
  const m = y.length;
  if (!n) return push(out, "ins", ys.join(""));
  if (!m) return push(out, "del", xs.join(""));
  const max = Math.min(n + m, MAX_D);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let i =
        k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])
          ? v[off + k + 1]
          : v[off + k - 1] + 1;
      let j = i - k;
      while (i < n && j < m && x[i] === y[j]) {
        i++;
        j++;
      }
      v[off + k] = i;
      if (i >= n && j >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) {
    push(out, "del", xs.join(""));
    push(out, "ins", ys.join(""));
    return;
  }
  // Walk the trace back from the end, collecting the edit script in reverse.
  const rev: DiffPiece[] = [];
  let i = n;
  let j = m;
  for (let d = found; d > 0; d--) {
    const vd = trace[d];
    const k = i - j;
    const prevK =
      k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1])
        ? k + 1
        : k - 1;
    const pi = vd[off + prevK];
    const pj = pi - prevK;
    while (i > pi && j > pj) {
      rev.push({ op: "eq", text: ys[--j] });
      i--;
    }
    if (i === pi) rev.push({ op: "ins", text: ys[--j] });
    else rev.push({ op: "del", text: xs[--i] });
  }
  while (i > 0 && j > 0) {
    rev.push({ op: "eq", text: ys[--j] });
    i--;
  }
  for (let r = rev.length - 1; r >= 0; r--) push(out, rev[r].op, rev[r].text);
}
