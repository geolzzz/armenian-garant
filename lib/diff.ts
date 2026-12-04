// Word-level difference of two texts (Myers' O(ND) algorithm) for the comparison of editions
// (step 08). Words, spaces and punctuation are separate tokens, so a changed figure or word is
// marked alone. A text rewritten completely (too many differences) comes out as one deletion and
// one insertion instead of a confetti of matches.

export type DiffOp = "eq" | "del" | "ins";
export interface DiffPiece {
  op: DiffOp;
  text: string;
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
  const x = tokenize(a);
  const y = tokenize(b);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    endX--;
    endY--;
  }
  const out: DiffPiece[] = [];
  push(out, "eq", x.slice(0, start).join(""));
  middle(x.slice(start, endX), y.slice(start, endY), out);
  push(out, "eq", x.slice(endX).join(""));
  return out;
}

function middle(x: string[], y: string[], out: DiffPiece[]) {
  const n = x.length;
  const m = y.length;
  if (!n) return push(out, "ins", y.join(""));
  if (!m) return push(out, "del", x.join(""));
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
    push(out, "del", x.join(""));
    push(out, "ins", y.join(""));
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
      rev.push({ op: "eq", text: x[--i] });
      j--;
    }
    if (i === pi) rev.push({ op: "ins", text: y[--j] });
    else rev.push({ op: "del", text: x[--i] });
  }
  while (i > 0 && j > 0) {
    rev.push({ op: "eq", text: x[--i] });
    j--;
  }
  for (let r = rev.length - 1; r >= 0; r--) push(out, rev[r].op, rev[r].text);
}
