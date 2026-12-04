import "server-only";

// Export of a check report (step 13): a summary on top, the problems by severity, then the
// document with every reference highlighted by status and a note on the margin.
// DOCX: notes are Word comments. PDF: notes stand in the right margin next to the line.
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import {
  AlignmentType,
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  TextRun,
} from "docx";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { STATUS_ORDER, type CheckReport, type CheckRef, type RefStatus } from "./types";

export interface MeaningNote {
  verdict: "fits" | "maybe_not";
  note: string;
  quote: string | null;
}

export interface ExportLabels {
  title: string;
  status: Record<RefStatus, string>;
  one: Record<RefStatus, string>;
  reason: (r: CheckRef["reason"]) => string;
  docDate: (date: string) => string;
  docDateGiven: string;
  noDate: string;
  problems: string;
  noProblems: string;
  document: string;
  lostOn: (date: string) => string;
  lostBy: (act: string) => string;
  changes: string;
  future: string;
  currentText: string;
  oldText: string;
  suggestions: string;
  meaningMaybe: string;
  meaningHint: string;
  generated: (date: string) => string;
  sourceOcr: string;
}

export interface ExportInput {
  report: CheckReport;
  meaning: Record<string, MeaningNote>;
  labels: ExportLabels;
  locale: string;
  /** Site origin, to turn relative links into addresses that work outside the site. */
  origin: string;
}

const NOTE_TEXT = 400;

const fmtDate = (locale: string, d: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(d));

const upper = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

const isProblem = (r: CheckRef, m?: MeaningNote) => r.status !== "ok" || m?.verdict === "maybe_not";

/** Severity order, then the order in the document. */
function problemsOf(input: ExportInput): CheckRef[] {
  const rank = (s: RefStatus) => STATUS_ORDER.indexOf(s);
  return input.report.refs
    .filter((r) => isProblem(r, input.meaning[r.id]))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.para - b.para || a.start - b.start);
}

/** The note on one reference, as lines of plain text. */
function noteLines(r: CheckRef, input: ExportInput): string[] {
  const { labels: L, locale, origin } = input;
  const out = [`${upper(L.one[r.status])}. ${L.reason(r.reason)}`];
  if (r.act?.title) out.push(`${r.act.title}${r.act.number ? ` (${r.act.number})` : ""}`);
  if (r.lost && (r.lost.date || r.lost.act)) {
    out.push(
      [r.lost.date && L.lostOn(fmtDate(locale, r.lost.date)), r.lost.act && L.lostBy(r.lost.act)]
        .filter(Boolean)
        .join(", "),
    );
  }
  if (r.changes?.length)
    out.push(`${L.changes}: ${r.changes.map((c) => `${fmtDate(locale, c.date)}, ${c.act}`).join("; ")}`);
  if (r.future?.length)
    out.push(`${L.future}: ${r.future.map((f) => `${fmtDate(locale, f.date)}${f.act ? `, ${f.act}` : ""}`).join("; ")}`);
  if (r.oldText) out.push(`${L.oldText}: ${cut(r.oldText, NOTE_TEXT)}`);
  if (r.normText && r.status !== "ok") out.push(`${L.currentText}: ${cut(r.normText, NOTE_TEXT)}`);
  if (r.suggestions?.length) out.push(`${L.suggestions}: ${r.suggestions.map((s) => s.label).join("; ")}`);
  const m = input.meaning[r.id];
  if (m?.verdict === "maybe_not")
    out.push(`${L.meaningMaybe}: ${m.note}${m.quote ? ` «${m.quote}»` : ""} (${L.meaningHint})`);
  const href = r.href ?? r.act?.href;
  if (href) out.push(/^https?:/.test(href) ? href : `${origin}/${locale}${href}`);
  return out;
}

/** The short note on the margin; the full one is in the problems list. */
function marginLines(r: CheckRef, input: ExportInput): string[] {
  const { labels: L, locale } = input;
  const out = [`${upper(L.one[r.status])}. ${L.reason(r.reason)}`];
  if (r.lost?.date) out.push(L.lostOn(fmtDate(locale, r.lost.date)));
  if (r.changes?.length)
    out.push(`${L.changes}: ${[...new Set(r.changes.map((c) => fmtDate(locale, c.date)))].join(", ")}`);
  if (r.future?.length) out.push(`${L.future}: ${r.future.map((f) => fmtDate(locale, f.date)).join(", ")}`);
  if (r.suggestions?.length) out.push(`${L.suggestions}: ${r.suggestions.slice(0, 2).map((x) => x.label.split(".")[0]).join(", ")}`);
  const m = input.meaning[r.id];
  if (m?.verdict === "maybe_not") out.push(L.meaningMaybe);
  return out;
}

function summaryLines(input: ExportInput): string[] {
  const { report, labels: L, locale } = input;
  const out: string[] = [];
  if (report.docDate)
    out.push(
      L.docDate(fmtDate(locale, report.docDate)) + (report.docDateFromText ? "" : ` (${L.docDateGiven})`),
    );
  else out.push(L.noDate);
  out.push(
    STATUS_ORDER.filter((s) => report.counts[s])
      .map((s) => `${L.status[s]}: ${report.counts[s]}`)
      .join("; "),
  );
  if (report.source === "ocr" || report.source === "image") out.push(L.sourceOcr);
  out.push(L.generated(fmtDate(locale, report.today)));
  return out;
}

/** Pieces of a paragraph: plain text and references, in order. */
function pieces(text: string, refs: CheckRef[]): { text: string; ref?: CheckRef }[] {
  const out: { text: string; ref?: CheckRef }[] = [];
  let at = 0;
  for (const r of [...refs].sort((a, b) => a.start - b.start)) {
    if (r.start < at) continue;
    if (r.start > at) out.push({ text: text.slice(at, r.start) });
    out.push({ text: text.slice(r.start, r.end), ref: r });
    at = r.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

function refsByPara(report: CheckReport): Map<number, CheckRef[]> {
  const m = new Map<number, CheckRef[]>();
  for (const r of report.refs) m.set(r.para, [...(m.get(r.para) ?? []), r]);
  return m;
}

// ---------- DOCX ----------

const FILL: Record<RefStatus, string> = {
  lost: "F9D5D3",
  changed: "FBE7D9",
  pending: "FBF0C9",
  not_found: "E6E6E6",
  unknown: "EFEFEF",
  ok: "DDF0E1",
};

export async function exportDocx(input: ExportInput): Promise<Buffer> {
  const { report, labels: L } = input;
  const problems = problemsOf(input);
  const numberOf = new Map(problems.map((r, i) => [r.id, i + 1]));
  const comments = problems.map((r) => ({
    id: numberOf.get(r.id)!,
    author: L.title,
    initials: "AG",
    date: new Date(report.today),
    children: noteLines(r, input).map((line) => new Paragraph({ children: [new TextRun(line)] })),
  }));

  const body: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(L.title)] }),
    ...summaryLines(input).map((s) => new Paragraph({ spacing: { after: 80 }, children: [new TextRun(s)] })),
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(L.problems)] }),
  ];
  if (!problems.length) body.push(new Paragraph({ children: [new TextRun(L.noProblems)] }));
  for (const r of problems) {
    const [first, ...rest] = noteLines(r, input);
    body.push(
      new Paragraph({
        spacing: { before: 120, after: 40 },
        children: [
          new TextRun({ text: `${numberOf.get(r.id)}. `, bold: true }),
          new TextRun({ text: r.text, bold: true, shading: { type: ShadingType.CLEAR, fill: FILL[r.status], color: "auto" } }),
          new TextRun({ text: ` ${first}` }),
        ],
      }),
      ...rest.map(
        (line) => new Paragraph({ indent: { left: 360 }, spacing: { after: 20 }, children: [new TextRun({ text: line, size: 18 })] }),
      ),
    );
  }

  body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(L.document)] }));
  const byPara = refsByPara(report);
  report.paragraphs.forEach((p, i) => {
    const children: (TextRun | CommentRangeStart | CommentRangeEnd)[] = [];
    for (const piece of pieces(p, byPara.get(i) ?? [])) {
      if (!piece.ref) {
        children.push(new TextRun(piece.text));
        continue;
      }
      const run = new TextRun({
        text: piece.text,
        shading: { type: ShadingType.CLEAR, fill: FILL[piece.ref.status], color: "auto" },
      });
      const n = numberOf.get(piece.ref.id);
      if (!n) {
        children.push(run);
        continue;
      }
      children.push(
        new CommentRangeStart(n),
        run,
        new CommentRangeEnd(n),
        new TextRun({ children: [new CommentReference(n)] }),
      );
    }
    body.push(new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 120 }, children }));
  });

  const doc = new Document({
    creator: L.title,
    title: L.title,
    styles: { default: { document: { run: { font: "DejaVu Sans", size: 21 } } } },
    comments: { children: comments },
    sections: [{ children: body }],
  });
  return Packer.toBuffer(doc);
}

// ---------- PDF ----------

const COLOR: Record<RefStatus, RGB> = {
  lost: rgb(0.976, 0.835, 0.827),
  changed: rgb(0.984, 0.906, 0.851),
  pending: rgb(0.984, 0.941, 0.788),
  not_found: rgb(0.9, 0.9, 0.9),
  unknown: rgb(0.937, 0.937, 0.937),
  ok: rgb(0.867, 0.941, 0.882),
};
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.38, 0.38, 0.42);
const RULE = rgb(0.75, 0.75, 0.78);

const A4 = { w: 595.28, h: 841.89 };
const M = { top: 56, bottom: 56, left: 50 };
const TEXT_W = 330;
const NOTE_X = M.left + TEXT_W + 18;
const NOTE_W = A4.w - NOTE_X - 36;

let fontCache: { regular: Uint8Array; bold: Uint8Array } | null = null;
async function fonts() {
  if (!fontCache) {
    const dir = path.join(process.cwd(), "assets", "fonts");
    const [regular, bold] = await Promise.all([
      readFile(path.join(dir, "DejaVuSans.ttf")),
      readFile(path.join(dir, "DejaVuSans-Bold.ttf")),
    ]);
    fontCache = { regular, bold };
  }
  return fontCache;
}

class Pdf {
  page!: PDFPage;
  y = 0;
  /** Lowest point taken by margin notes on the current page. */
  noteY = 0;
  constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
    readonly known: (cp: number) => boolean,
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.y = A4.h - M.top;
    this.noteY = this.y;
  }

  /** Characters the font has no glyph for would break the PDF: replace them. */
  clean(s: string) {
    let out = "";
    for (const ch of s.replace(/\t/g, " ")) {
      const cp = ch.codePointAt(0)!;
      out += cp < 32 ? " " : this.known(cp) ? ch : "?";
    }
    return out;
  }

  width(s: string, size: number, f = this.font) {
    return f.widthOfTextAtSize(s, size);
  }

  /** Splits text into lines that fit `w`, breaking long words if needed. */
  wrap(text: string, size: number, w: number, f = this.font): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of this.clean(text).split(/(\s+)/)) {
      if (!word) continue;
      const next = line + word;
      if (this.width(next, size, f) <= w || !line.trim()) {
        line = next;
        while (this.width(line, size, f) > w && line.length > 1) {
          let k = line.length - 1;
          while (k > 1 && this.width(line.slice(0, k), size, f) > w) k--;
          lines.push(line.slice(0, k));
          line = line.slice(k);
        }
      } else {
        lines.push(line.trimEnd());
        line = /^\s+$/.test(word) ? "" : word;
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
    return lines.length ? lines : [""];
  }

  ensure(h: number) {
    if (this.y - h < M.bottom) this.newPage();
  }

  /** A block of text over the full width. */
  block(text: string, size: number, opts: { bold?: boolean; color?: RGB; indent?: number; after?: number } = {}) {
    const f = opts.bold ? this.bold : this.font;
    const x = M.left + (opts.indent ?? 0);
    const lh = size * 1.35;
    for (const line of this.wrap(text, size, A4.w - x - 36, f)) {
      this.ensure(lh);
      this.page.drawText(line, { x, y: this.y - size, size, font: f, color: opts.color ?? INK });
      this.y -= lh;
    }
    this.y -= opts.after ?? 0;
  }

  rule() {
    this.ensure(10);
    this.page.drawLine({
      start: { x: M.left, y: this.y - 4 },
      end: { x: A4.w - 36, y: this.y - 4 },
      thickness: 0.5,
      color: RULE,
    });
    this.y -= 12;
  }

  /** A note in the right margin, as close to `top` as the notes above it allow. */
  note(top: number, n: number, lines: string[], status: RefStatus) {
    const size = 6.5;
    const lh = size * 1.3;
    let y = Math.min(top, this.noteY);
    const wrapped = lines.flatMap((l, i) => this.wrap(i === 0 ? `${n}. ${l}` : l, size, NOTE_W - 6));
    // What does not fit above the bottom margin is cut: the full note is in the problems list.
    const room = Math.floor((y - M.bottom) / lh);
    if (room < 1) return;
    const shown = wrapped.length > room ? [...wrapped.slice(0, room - 1), `${n}. …`] : wrapped;
    this.page.drawRectangle({ x: NOTE_X, y: y - shown.length * lh - 1, width: 2, height: shown.length * lh, color: COLOR[status] });
    for (const [i, line] of shown.entries()) {
      this.page.drawText(line, {
        x: NOTE_X + 6,
        y: y - size - i * lh,
        size,
        font: i === 0 ? this.bold : this.font,
        color: i === 0 ? INK : MUTED,
      });
    }
    y -= shown.length * lh + 4;
    this.noteY = y;
  }

  /** A paragraph of the document: words drawn one by one so that references can be highlighted. */
  paragraph(text: string, refs: CheckRef[], numberOf: Map<number, number>, input: ExportInput) {
    const size = 9;
    const lh = size * 1.45;
    const words: { text: string; start: number }[] = [];
    for (const m of text.matchAll(/\S+/g)) words.push({ text: m[0], start: m.index! });
    const refAt = (pos: number) => refs.find((r) => pos >= r.start && pos < r.end);
    const space = this.width(" ", size);
    let x = M.left;
    this.ensure(lh);
    let lineTop = this.y;
    const pending: CheckRef[] = [];
    const flushNotes = () => {
      for (const r of pending.splice(0)) {
        const n = numberOf.get(r.id);
        if (n) this.note(lineTop, n, marginLines(r, input), r.status);
      }
    };
    for (const [i, w] of words.entries()) {
      const s = this.clean(w.text);
      const ww = this.width(s, size);
      if (x > M.left && x + ww > M.left + TEXT_W) {
        flushNotes();
        this.y -= lh;
        x = M.left;
        if (this.y - lh < M.bottom) this.newPage();
        lineTop = this.y;
      }
      const r = refAt(w.start);
      if (r) {
        const joinNext = i + 1 < words.length && refAt(words[i + 1].start) === r;
        this.page.drawRectangle({
          x: x - 1,
          y: this.y - size - 2.5,
          width: ww + (joinNext ? space : 0) + 2,
          height: size + 4,
          color: COLOR[r.status],
        });
      }
      // The first word of a numbered reference: its note goes on the margin next to this line.
      const first = refs.find(
        (x) => numberOf.has(x.id) && w.start <= x.start && x.start < w.start + w.text.length,
      );
      if (first) pending.push(first);
      this.page.drawText(s, { x, y: this.y - size, size, font: this.font, color: INK });
      x += ww;
      // After the last word of a numbered reference: its number, raised, taking its own room.
      const last = refs.find(
        (x) => numberOf.has(x.id) && w.start < x.end && x.end <= w.start + w.text.length,
      );
      if (last) {
        const n = String(numberOf.get(last.id));
        this.page.drawText(n, { x: x + 1, y: this.y - size + 4.5, size: 5.5, font: this.bold, color: MUTED });
        x += this.width(n, 5.5, this.bold) + 1.5;
      }
      x += space;
    }
    flushNotes();
    this.y -= lh + 4;
  }
}

export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
  const { report, labels: L } = input;
  const f = await fonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(f.regular, { subset: true });
  const bold = await doc.embedFont(f.bold, { subset: true });
  const glyphs = fontkit.create(Buffer.from(f.regular));
  const known = (cp: number) => glyphs.hasGlyphForCodePoint(cp);
  doc.setTitle(L.title);
  doc.setCreator(L.title);

  const pdf = new Pdf(doc, font, bold, known);
  pdf.block(L.title, 16, { bold: true, after: 6 });
  for (const s of summaryLines(input)) pdf.block(s, 9, { color: MUTED, after: 2 });
  pdf.rule();

  const problems = problemsOf(input);
  const numberOf = new Map(problems.map((r, i) => [r.id, i + 1]));
  pdf.block(L.problems, 12, { bold: true, after: 4 });
  if (!problems.length) pdf.block(L.noProblems, 9);
  for (const r of problems) {
    const [first, ...rest] = noteLines(r, input);
    pdf.ensure(28);
    pdf.page.drawRectangle({ x: M.left - 8, y: pdf.y - 10, width: 4, height: 10, color: COLOR[r.status] });
    pdf.block(`${numberOf.get(r.id)}. ${r.text}`, 9, { bold: true });
    pdf.block(first, 8.5, { indent: 12 });
    for (const line of rest) pdf.block(line, 7.5, { indent: 12, color: MUTED });
    pdf.y -= 5;
  }

  pdf.newPage();
  pdf.block(L.document, 12, { bold: true, after: 6 });
  const byPara = refsByPara(report);
  report.paragraphs.forEach((p, i) => pdf.paragraph(p, byPara.get(i) ?? [], numberOf, input));
  return doc.save();
}
