import "server-only";

// Export of a contract risk analysis (step 17). DOCX with comments: the contract with every
// problem clause marked and the finding as a Word comment, problems of the contract as a whole
// on its first paragraph. DOCX with changes: the proposed wordings as tracked changes (the clause
// deleted, the new wording inserted) that the user accepts or rejects in Word. PDF: the report.
import fontkit from "@pdf-lib/fontkit";
import {
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  DeletedTextRun,
  Document,
  HeadingLevel,
  InsertedTextRun,
  Packer,
  Paragraph,
  ShadingType,
  TextRun,
} from "docx";
import { PDFDocument, rgb } from "pdf-lib";
import { fonts, MUTED, Pdf } from "./export";
import {
  SEVERITY_ORDER,
  type RiskFinding,
  type RiskReport,
  type RiskSeverity,
} from "./risk-types";

export interface RiskLabels {
  title: string;
  counts: string;
  severity: Record<RiskSeverity, string>;
  kind: (k: RiskFinding["kind"]) => string;
  norm: string;
  practice: string;
  fix: string;
  whole: string;
  document: string;
  foreignLaw: string;
  disclaimer: string;
  editionDiffers: string;
  author: string;
}

const FILL: Record<RiskSeverity, string> = {
  critical: "F9D5D3",
  major: "FBF0C9",
  minor: "E6E6E6",
};

function noteLines(f: RiskFinding, L: RiskLabels): string[] {
  const out = [`${L.severity[f.severity]}: ${L.kind(f.kind)}`, f.explanation];
  if (f.address && f.normQuote)
    out.push(`${L.norm}: ${f.normLabel ?? f.address} «${f.normQuote}»`);
  else if (f.practice) out.push(L.practice);
  if (f.editionDiffers) out.push(L.editionDiffers);
  if (f.fix) out.push(`${L.fix}: ${f.fix}`);
  return out;
}

function headLines(r: RiskReport, L: RiskLabels): string[] {
  return [
    L.counts,
    r.summary,
    ...(r.foreignLaw ? [L.foreignLaw] : []),
    L.disclaimer,
  ].filter(Boolean);
}

/** Pieces of a paragraph: plain text and the clauses findings point at (first finding wins). */
function pieces(text: string, list: RiskFinding[]) {
  const out: { text: string; f?: RiskFinding }[] = [];
  let at = 0;
  const sorted = list
    .filter((f) => f.start !== undefined)
    .sort(
      (a, b) =>
        a.start! - b.start! ||
        SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
    );
  for (const f of sorted) {
    if (f.start! < at) continue;
    if (f.start! > at) out.push({ text: text.slice(at, f.start) });
    out.push({ text: text.slice(f.start, f.end), f });
    at = f.end!;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export async function exportRiskDocx(
  report: RiskReport,
  L: RiskLabels,
  mode: "comments" | "changes",
): Promise<Buffer> {
  const date = new Date(report.today).toISOString();
  const comments = report.findings.map((f) => ({
    id: f.id,
    author: L.author,
    initials: "AG",
    date: new Date(report.today),
    children: noteLines(f, L).map(
      (line) => new Paragraph({ children: [new TextRun(line)] }),
    ),
  }));
  const body: Paragraph[] = [];
  const whole = report.findings.filter(
    (f) => f.para === null || f.start === undefined,
  );
  let revision = 1;

  if (mode === "comments") {
    body.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        children: [new TextRun(L.title)],
      }),
    );
    for (const s of headLines(report, L))
      body.push(
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun(s)] }),
      );
    if (whole.length) {
      body.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun(L.whole)],
        }),
      );
      for (const f of whole) {
        const [first, ...rest] = noteLines(f, L);
        body.push(
          new Paragraph({
            spacing: { before: 100 },
            children: [
              new CommentRangeStart(f.id),
              new TextRun({
                text: first,
                bold: true,
                shading: {
                  type: ShadingType.CLEAR,
                  fill: FILL[f.severity],
                  color: "auto",
                },
              }),
              new CommentRangeEnd(f.id),
              new TextRun({ children: [new CommentReference(f.id)] }),
            ],
          }),
          ...rest.map(
            (line) =>
              new Paragraph({
                indent: { left: 360 },
                children: [new TextRun({ text: line, size: 19 })],
              }),
          ),
        );
      }
    }
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: true,
        children: [new TextRun(L.document)],
      }),
    );
  }

  report.paragraphs.forEach((p, i) => {
    const list = report.findings.filter(
      (f) => f.para === i && f.start !== undefined,
    );
    const children: (
      | TextRun
      | InsertedTextRun
      | DeletedTextRun
      | CommentRangeStart
      | CommentRangeEnd
    )[] = [];
    for (const piece of pieces(p, list)) {
      if (!piece.f) {
        children.push(new TextRun(piece.text));
        continue;
      }
      const f = piece.f;
      if (mode === "changes" && f.fix) {
        children.push(
          new CommentRangeStart(f.id),
          new DeletedTextRun({
            id: revision++,
            author: L.author,
            date,
            text: piece.text,
          }),
          new InsertedTextRun({
            id: revision++,
            author: L.author,
            date,
            text: f.fix,
          }),
          new CommentRangeEnd(f.id),
          new TextRun({ children: [new CommentReference(f.id)] }),
        );
      } else {
        children.push(
          new CommentRangeStart(f.id),
          new TextRun({
            text: piece.text,
            shading: {
              type: ShadingType.CLEAR,
              fill: FILL[f.severity],
              color: "auto",
            },
          }),
          new CommentRangeEnd(f.id),
          new TextRun({ children: [new CommentReference(f.id)] }),
        );
      }
    }
    body.push(new Paragraph({ spacing: { after: 120 }, children }));
  });

  // missing terms: in the changes version, the proposed wording added at the end as an insertion
  if (mode === "changes")
    for (const f of whole)
      body.push(
        new Paragraph({
          spacing: { before: 120 },
          children: [
            new CommentRangeStart(f.id),
            ...(f.fix
              ? [
                  new InsertedTextRun({
                    id: revision++,
                    author: L.author,
                    date,
                    text: f.fix,
                  }),
                ]
              : [new TextRun({ text: L.kind(f.kind), italics: true })]),
            new CommentRangeEnd(f.id),
            new TextRun({ children: [new CommentReference(f.id)] }),
          ],
        }),
      );

  const doc = new Document({
    creator: L.author,
    title: L.title,
    styles: {
      default: { document: { run: { font: "DejaVu Sans", size: 21 } } },
    },
    comments: { children: comments },
    features: mode === "changes" ? { trackRevisions: true } : undefined,
    sections: [{ children: body }],
  });
  return Packer.toBuffer(doc);
}

const COLOR = {
  critical: rgb(0.85, 0.2, 0.18),
  major: rgb(0.85, 0.6, 0.1),
  minor: rgb(0.6, 0.6, 0.62),
};

export async function exportRiskPdf(
  report: RiskReport,
  L: RiskLabels,
): Promise<Uint8Array> {
  const f = await fonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(f.regular, { subset: true });
  const bold = await doc.embedFont(f.bold, { subset: true });
  const glyphs = fontkit.create(Buffer.from(f.regular));
  doc.setTitle(L.title);
  doc.setCreator(L.author);
  const pdf = new Pdf(doc, font, bold, (cp) => glyphs.hasGlyphForCodePoint(cp));
  pdf.block(L.title, 16, { bold: true, after: 6 });
  for (const s of headLines(report, L)) pdf.block(s, 9, { after: 3 });
  pdf.rule();
  for (const fd of report.findings) {
    pdf.ensure(40);
    pdf.page.drawRectangle({
      x: 42,
      y: pdf.y - 10,
      width: 4,
      height: 10,
      color: COLOR[fd.severity],
    });
    const [first, ...rest] = noteLines(fd, L);
    pdf.block(`${fd.id}. ${first}`, 9.5, { bold: true });
    if (fd.clause)
      pdf.block(`«${fd.clause}»`, 8.5, { indent: 12, color: MUTED });
    for (const line of rest) pdf.block(line, 8.5, { indent: 12 });
    pdf.y -= 6;
  }
  return doc.save();
}
