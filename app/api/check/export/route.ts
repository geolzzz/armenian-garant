import type { NextRequest } from "next/server";
import { createTranslator } from "next-intl";
import { routing } from "@/i18n/routing";
import { exportDocx, exportPdf, type ExportLabels, type MeaningNote } from "@/lib/check/export";
import { STATUS_ORDER, type CheckReport, type RefStatus } from "@/lib/check/types";

// Step 13: the report as PDF or DOCX. The client sends back the report it got from /api/check;
// it is laid out in memory and returned, nothing is stored.
const MAX_BODY = 3_000_000;

function looksLikeReport(x: unknown): x is CheckReport {
  if (!x || typeof x !== "object") return false;
  const r = x as Partial<CheckReport>;
  return (
    Array.isArray(r.paragraphs) &&
    r.paragraphs.every((p) => typeof p === "string") &&
    Array.isArray(r.refs) &&
    r.refs.every(
      (f) =>
        f &&
        typeof f.id === "number" &&
        typeof f.para === "number" &&
        typeof f.start === "number" &&
        typeof f.end === "number" &&
        typeof f.text === "string" &&
        STATUS_ORDER.includes(f.status) &&
        f.para >= 0 &&
        f.para < r.paragraphs!.length,
    ) &&
    !!r.counts &&
    typeof r.today === "string"
  );
}

export async function POST(request: NextRequest) {
  const format = request.nextUrl.searchParams.get("format");
  if (format !== "pdf" && format !== "docx")
    return Response.json({ error: "bad_request" }, { status: 400 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "too_large" }, { status: 413 });
  let body: { report?: unknown; meaning?: unknown; locale?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (!looksLikeReport(body.report))
    return Response.json({ error: "bad_request" }, { status: 400 });
  const locale = routing.locales.find((l) => l === body.locale) ?? routing.defaultLocale;
  const meaning: Record<string, MeaningNote> = {};
  if (body.meaning && typeof body.meaning === "object") {
    for (const [id, m] of Object.entries(body.meaning as Record<string, unknown>)) {
      const v = m as Partial<MeaningNote> | null;
      if (v && (v.verdict === "fits" || v.verdict === "maybe_not") && typeof v.note === "string")
        meaning[id] = {
          verdict: v.verdict,
          note: v.note.slice(0, 600),
          quote: typeof v.quote === "string" ? v.quote.slice(0, 600) : null,
        };
    }
  }

  // getTranslations needs the request locale, which Route Handlers do not have yet.
  const messages = (await import(`@/messages/${locale}.json`)).default;
  const t = createTranslator({ locale, messages, namespace: "Check" });
  const per = (prefix: "status" | "one") =>
    Object.fromEntries(STATUS_ORDER.map((s) => [s, t(`${prefix}_${s}`)])) as Record<RefStatus, string>;
  const labels: ExportLabels = {
    title: t("title"),
    status: per("status"),
    one: per("one"),
    reason: (r) => t(`reason_${r}`),
    docDate: (date) => t("docDate", { date }),
    docDateGiven: t("docDateGiven"),
    noDate: t("noDate"),
    problems: t("problems"),
    noProblems: t("noProblems"),
    document: t("document"),
    lostOn: (date) => t("lostOn", { date }),
    lostBy: (act) => t("lostBy", { act }),
    changes: t("changes"),
    future: t("future"),
    currentText: t("currentText"),
    oldText: t("oldText"),
    suggestions: t("suggestions"),
    meaningMaybe: t("meaningMaybe"),
    meaningHint: t("meaningHint"),
    generated: (date) => t("generated", { date }),
    sourceOcr: t("source_ocr"),
  };
  const input = {
    report: body.report,
    meaning,
    labels,
    locale,
    origin: request.nextUrl.origin,
  };
  try {
    if (format === "docx") {
      const buf = await exportDocx(input);
      return new Response(new Uint8Array(buf), {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-disposition": 'attachment; filename="check-report.docx"',
          "cache-control": "no-store",
        },
      });
    }
    const bytes = await exportPdf(input);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="check-report.pdf"',
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    console.error("[check-export] failed:", err instanceof Error ? err.message : "error");
    return Response.json({ error: "failed" }, { status: 500 });
  } finally {
    console.log(`[check-export] ${format} ${body.report.refs.length} refs`);
  }
}
