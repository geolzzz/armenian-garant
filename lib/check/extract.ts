import "server-only";

// Text of an uploaded document (step 13): DOCX, text PDF, scanned PDF or an image (OCR with
// Armenian, Russian and English), or plain text. Everything happens in memory and through pipes:
// the file is never written to disk (client documents are privileged).
import { spawn } from "node:child_process";
import { inflateRawSync } from "node:zlib";
import type { CheckReport } from "./types";

export const MAX_UPLOAD = 15 * 1024 * 1024;
const MAX_OCR_PAGES = 30;
const OCR_LANGS = "hye+rus+eng";

export class ExtractError extends Error {
  constructor(public code: "unsupported" | "empty" | "too_large" | "tool_missing" | "failed") {
    super(code);
  }
}

function run(cmd: string, args: string[], input: Buffer, timeoutMs = 60_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (c: Buffer) => chunks.push(c));
    p.on("error", (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new ExtractError(e.code === "ENOENT" ? "tool_missing" : "failed"));
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new ExtractError("failed"));
    });
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  });
}

// ------------------------------------------------------------------ DOCX

/** One file of a ZIP archive, read from the central directory. */
function unzipEntry(zip: Buffer, name: string): Buffer | null {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--)
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= zip.length; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const entry = zip.toString("utf8", p + 46, p + 46 + nameLen);
    if (entry === name) {
      const lNameLen = zip.readUInt16LE(local + 26);
      const lExtraLen = zip.readUInt16LE(local + 28);
      const start = local + 30 + lNameLen + lExtraLen;
      const data = zip.subarray(start, start + size);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === "#"
      ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
      : (ENTITIES[e] ?? m),
  );

export function docxParagraphs(file: Buffer): string[] {
  const xml = unzipEntry(file, "word/document.xml");
  if (!xml) throw new ExtractError("unsupported");
  const body = xml.toString("utf8");
  const out: string[] = [];
  for (const p of body.split(/<\/w:p>/)) {
    let text = "";
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g))
      text += m[1] !== undefined ? unescapeXml(m[1]) : " ";
    text = text.replace(/\s+/g, " ").trim();
    if (text) out.push(text);
  }
  return out;
}

// ------------------------------------------------------------------ PDF and images

/** A line that ends with an abbreviation ("ст.", "ч.", "հոդ.") goes on in the next line. */
const ABBR_END =
  /(?<![\p{L}])(?:ст|ст-и|ч|п|пп|подп|абз|гл|разд|г|гг|см|т|art|para|p|no|հոդ|մաս|կետ|ենթակետ|N|№)\.$/iu;

/**
 * Typical OCR slips in Russian text, where the Armenian model wins on a short token: "ч." read
 * as Վ or Կ before a number, «О» read as zero before a word. Only in lines that are mostly Cyrillic (an English line is left alone).
 */
const HOMOGLYPH: Record<string, string> = {
  A: "А", B: "В", C: "С", E: "Е", H: "Н", K: "К", M: "М", O: "О", P: "Р", T: "Т", X: "Х",
  a: "а", c: "с", e: "е", o: "о", p: "р", x: "х", y: "у",
};

export function fixOcr(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const cyr = (line.match(/[А-Яа-яЁё]/g) ?? []).length;
      const arm = (line.match(/[\u0531-\u0587]/g) ?? []).length;
      if (cyr < 10 || arm * 5 > cyr) return line;
      return line
        .replace(/(?<![\p{L}])[ՎԿ]\.(?=\s*\d)/gu, "ч.")
        .replace(/([«"„(]\s?)0(?=\s+[а-яё])/g, "$1О")
        // A word made only of Latin letters that look Cyrillic ("PA" for "РА").
        .replace(/(?<![\p{L}])[ABCEHKMOPTXaceopxy]{1,4}(?![\p{L}])/gu, (w) =>
          [...w].map((c) => HOMOGLYPH[c] ?? c).join(""),
        );
    })
    .join("\n");
}

function pdfLines(text: string): string[] {
  // A line break inside a sentence joins; an empty line, or a line ending a sentence, splits.
  const out: string[] = [];
  let cur = "";
  for (const raw of text.replace(/\f/g, "\n\n").split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) {
      if (cur) out.push(cur);
      cur = "";
      continue;
    }
    if (cur && /[-‐]$/.test(cur) && /^\p{Ll}/u.test(line)) cur = cur.slice(0, -1) + line;
    else cur = cur ? `${cur} ${line}` : line;
    if (/[.:;։!?]$/.test(line) && !ABBR_END.test(line) && line.length < 200) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

async function ocrImage(image: Buffer): Promise<string> {
  return fixOcr((await run("tesseract", ["stdin", "stdout", "-l", OCR_LANGS], image, 120_000)).toString("utf8"));
}

async function pdfText(file: Buffer): Promise<{ paragraphs: string[]; source: CheckReport["source"] }> {
  const info = (await run("pdfinfo", ["-"], file)).toString("utf8");
  const pages = Number(info.match(/Pages:\s+(\d+)/)?.[1] ?? 0);
  const text = (await run("pdftotext", ["-enc", "UTF-8", "-", "-"], file)).toString("utf8");
  // A text layer has words on every page; a scan has none or a few stray characters.
  if (letters(text) >= 40 * Math.max(1, pages)) return { paragraphs: pdfLines(text), source: "pdf" };
  const parts: string[] = [];
  for (let page = 1; page <= Math.min(pages, MAX_OCR_PAGES); page++) {
    const png = await run(
      "pdftoppm",
      ["-r", "250", "-png", "-gray", "-f", String(page), "-l", String(page), "-singlefile", "-"],
      file,
    );
    parts.push(await ocrImage(png));
  }
  return { paragraphs: pdfLines(parts.join("\n\n")), source: "ocr" };
}

export async function extractText(
  file: Buffer,
  name: string,
  type: string,
): Promise<{ paragraphs: string[]; source: CheckReport["source"] }> {
  if (file.length > MAX_UPLOAD) throw new ExtractError("too_large");
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const head = file.subarray(0, 5).toString("latin1");
  let res: { paragraphs: string[]; source: CheckReport["source"] };
  if (head.startsWith("%PDF")) res = await pdfText(file);
  else if (head.startsWith("PK") && (ext === "docx" || type.includes("word")))
    res = { paragraphs: docxParagraphs(file), source: "docx" };
  else if (/^image\/(png|jpe?g|tiff|bmp|webp)$/.test(type) || ["png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"].includes(ext))
    res = { paragraphs: pdfLines(await ocrImage(file)), source: "image" };
  else if (type.startsWith("text/") || ext === "txt")
    res = {
      paragraphs: file
        .toString("utf8")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      source: "text",
    };
  else throw new ExtractError("unsupported");
  if (!res.paragraphs.some((p) => letters(p) > 0)) throw new ExtractError("empty");
  return res;
}
