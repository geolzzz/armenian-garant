import type { NextRequest } from "next/server";
import { checkDocument, toParagraphs } from "@/lib/check/check";
import { ExtractError, extractText, MAX_UPLOAD } from "@/lib/check/extract";

// Step 13: check the references to RA law in a client's document. The document is read in
// memory and dropped with the response: nothing is stored, and the log gets counters only.
const MAX_TEXT = 400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const dateRaw = form.get("date");
  const date = typeof dateRaw === "string" && ISO.test(dateRaw) ? dateRaw : null;
  const file = form.get("file");
  const text = form.get("text");
  try {
    let paragraphs: string[];
    let source: "text" | "docx" | "pdf" | "ocr" | "image" = "text";
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD)
        return Response.json({ error: "too_large" }, { status: 413 });
      const res = await extractText(Buffer.from(await file.arrayBuffer()), file.name, file.type);
      paragraphs = res.paragraphs;
      source = res.source;
    } else if (typeof text === "string" && text.trim()) {
      if (text.length > MAX_TEXT)
        return Response.json({ error: "too_large" }, { status: 413 });
      paragraphs = toParagraphs(text);
    } else return Response.json({ error: "empty" }, { status: 400 });

    const report = await checkDocument({ paragraphs, date, source });
    // Counters only: never the text or the references themselves.
    console.log(
      `[check] ${source} ${report.chars} chars, ${report.refs.length} refs, ${report.ms} ms`,
    );
    return Response.json(report, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (err instanceof ExtractError)
      return Response.json(
        { error: err.code },
        { status: err.code === "unsupported" || err.code === "empty" ? 415 : 500 },
      );
    console.error("[check] failed:", err instanceof Error ? err.name : "error");
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
