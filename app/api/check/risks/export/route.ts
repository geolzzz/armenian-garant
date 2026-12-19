import type { NextRequest } from "next/server";
import { createTranslator } from "next-intl";
import { longDate } from "@/components/format";
import {
  exportRiskDocx,
  exportRiskPdf,
  type RiskLabels,
} from "@/lib/check/risk-export";
import type { RiskReport } from "@/lib/check/risk-types";

// Step 17: the risk report as DOCX (comments, or proposed wordings as tracked changes) or PDF.
// Built from the report the browser sends back; nothing is stored.
export async function POST(request: NextRequest) {
  const format = request.nextUrl.searchParams.get("format");
  if (format !== "comments" && format !== "changes" && format !== "pdf")
    return Response.json({ error: "bad_request" }, { status: 400 });
  let body: { report?: RiskReport; locale?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const r = body.report;
  if (!r || !Array.isArray(r.paragraphs) || !Array.isArray(r.findings))
    return Response.json({ error: "bad_request" }, { status: 400 });
  const locale =
    body.locale === "hy" || body.locale === "en" ? body.locale : "ru";
  // getTranslations needs the request locale, which Route Handlers do not have yet.
  const messages = (await import(`@/messages/${locale}.json`)).default;
  const t = createTranslator({ locale, messages, namespace: "Risks" });
  const L: RiskLabels = {
    title: t("exportTitle"),
    counts: t("counts", r.counts),
    severity: {
      critical: t("severity_critical"),
      major: t("severity_major"),
      minor: t("severity_minor"),
    },
    kind: (k) => t(`kind_${k}`),
    norm: t("norm"),
    practice: t("practiceNote"),
    fix: t("fix"),
    whole: t("whole"),
    document: t("document"),
    foreignLaw: t("foreignLaw"),
    disclaimer: t("disclaimer", { date: longDate(locale, r.today) }),
    editionDiffers: t("editionDiffers"),
    author: t("author"),
  };
  try {
    if (format === "pdf") {
      const pdf = await exportRiskPdf(r, L);
      return new Response(Buffer.from(pdf), {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="contract-risks.pdf"',
          "cache-control": "no-store",
        },
      });
    }
    const docx = await exportRiskDocx(r, L, format);
    return new Response(new Uint8Array(docx), {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": `attachment; filename="contract-${format}.docx"`,
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    console.error(
      "[risks] export failed:",
      err instanceof Error ? err.name : "error",
    );
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
