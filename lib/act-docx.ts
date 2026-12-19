import "server-only";

// An act as a Word document: requisites, provenance, then the text with its structure.
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import { nodeLabel } from "../components/act/labels";
import type { Act, Part, StructureNode } from "./data/types";

export interface DocxLabels {
  requisites: [string, string][];
  source: string;
  note: string;
  annexes: string;
  repealed: string;
}

const FONT = "Noto Serif Armenian";

function partParagraphs(parts: Part[]): Paragraph[] {
  const out: Paragraph[] = [];
  for (const p of parts) {
    out.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          ...(p.numbered !== false
            ? [new TextRun({ text: `${p.number}. `, bold: true })]
            : []),
          new TextRun(p.text),
        ],
      }),
    );
    for (const pt of p.points ?? []) {
      out.push(
        new Paragraph({
          indent: { left: 400 },
          spacing: { after: 80 },
          children: [
            new TextRun({ text: `${pt.number}) `, bold: true }),
            new TextRun(pt.text),
          ],
        }),
      );
      for (const sp of pt.subpoints ?? [])
        out.push(
          new Paragraph({
            indent: { left: 800 },
            spacing: { after: 60 },
            children: [new TextRun(`${sp.number}) ${sp.text}`)],
          }),
        );
    }
  }
  return out;
}

function nodes(
  list: StructureNode[],
  act: Act,
  labels: DocxLabels,
  out: Paragraph[],
) {
  for (const n of list) {
    const label = nodeLabel(n, act.lang);
    if (n.kind === "article") {
      out.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 240, after: 120 },
          children: [
            new TextRun({ text: `${label}. ${n.title ?? ""}`, bold: true }),
            ...(n.status === "repealed"
              ? [new TextRun({ text: ` (${labels.repealed})`, italics: true })]
              : []),
          ],
        }),
      );
      for (const x of n.intro ?? [])
        out.push(new Paragraph({ children: [new TextRun(x)] }));
      out.push(...partParagraphs(n.parts ?? []));
      for (const x of n.notes ?? [])
        out.push(
          new Paragraph({
            children: [new TextRun({ text: x, size: 18, italics: true })],
          }),
        );
      continue;
    }
    out.push(
      new Paragraph({
        heading:
          n.kind === "section"
            ? HeadingLevel.HEADING_1
            : HeadingLevel.HEADING_2,
        alignment: AlignmentType.CENTER,
        spacing: { before: 360, after: 160 },
        children: [
          new TextRun({ text: label, bold: true }),
          new TextRun({ text: n.title ?? "", bold: true, break: 1 }),
        ],
      }),
    );
    for (const x of n.intro ?? [])
      out.push(new Paragraph({ children: [new TextRun(x)] }));
    nodes(n.children ?? [], act, labels, out);
  }
}

export async function actDocx(act: Act, labels: DocxLabels): Promise<Buffer> {
  const body: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: act.title, bold: true })],
    }),
    ...labels.requisites.map(
      ([k, v]) =>
        new Paragraph({
          children: [
            new TextRun({ text: `${k}: `, bold: true }),
            new TextRun(v),
          ],
        }),
    ),
    new Paragraph({
      spacing: { before: 120 },
      children: [new TextRun({ text: labels.source, size: 18 })],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [new TextRun({ text: labels.note, size: 18, italics: true })],
    }),
    ...act.preamble.map(
      (x) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun(x)],
        }),
    ),
  ];
  nodes(act.structure, act, labels, body);
  body.push(...partParagraphs(act.parts));
  if (act.annexes.length) {
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun(labels.annexes)],
      }),
    );
    for (const a of act.annexes) {
      body.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun(a.title)],
        }),
      );
      for (const line of a.text.split("\n"))
        body.push(new Paragraph({ children: [new TextRun(line)] }));
    }
  }
  const doc = new Document({
    creator: "Armenian legal information prototype",
    title: act.title,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{ children: body }],
  });
  return Packer.toBuffer(doc);
}
