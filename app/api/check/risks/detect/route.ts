import type { NextRequest } from "next/server";
import { aiConfigured } from "@/lib/ai/client";
import { limited, requester } from "@/lib/ai/rate-limit";
import { toParagraphs } from "@/lib/check/check";
import { documentDate } from "@/lib/check/dates";
import { ExtractError, extractText, MAX_UPLOAD } from "@/lib/check/extract";
import type { RiskDetect } from "@/lib/check/risk-types";
import { detectType } from "@/lib/check/risks";
import { getChecklists, usable } from "@/lib/data/checklists";

// Step 17, first stage: the document's text and a guess of the contract type, for the user to
// confirm with their role. The text goes back to the browser; nothing is stored, the log gets
// counters only. The model is asked only after the user agreed to send the text to it.
const MAX_TEXT = 400_000;
const PER_WINDOW = Number(process.env.RISKS_PER_10MIN ?? 10);

export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (form.get("consent") !== "1")
    return Response.json({ error: "consent" }, { status: 400 });
  const file = form.get("file");
  const text = form.get("text");
  try {
    let paragraphs: string[];
    let source: RiskDetect["source"] = "text";
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD)
        return Response.json({ error: "too_large" }, { status: 413 });
      const res = await extractText(
        Buffer.from(await file.arrayBuffer()),
        file.name,
        file.type,
      );
      paragraphs = res.paragraphs;
      source = res.source;
    } else if (typeof text === "string" && text.trim()) {
      if (text.length > MAX_TEXT)
        return Response.json({ error: "too_large" }, { status: 413 });
      paragraphs = toParagraphs(text);
    } else return Response.json({ error: "empty" }, { status: 400 });

    const all = await getChecklists();
    const types = all
      .filter((c) => c.status !== "rejected")
      .map((c) => ({
        type: c.type,
        title: c.title,
        roles: c.roles,
        approved: usable(c),
      }));
    let type: string | null = null;
    if (aiConfigured("risks")) {
      if (limited("risks-detect", await requester(request.headers), PER_WINDOW))
        return Response.json({ error: "rate_limited" }, { status: 429 });
      type = await detectType(paragraphs, all.filter(usable), request.signal);
    }
    const date = documentDate(paragraphs);
    console.log(
      `[risks] detect ${source} ${paragraphs.join("").length} chars -> ${type ?? "?"}`,
    );
    const body: RiskDetect = {
      paragraphs,
      source,
      type,
      docDate: date ?? null,
      types,
    };
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    if (err instanceof ExtractError)
      return Response.json(
        { error: err.code },
        {
          status:
            err.code === "unsupported" || err.code === "empty" ? 415 : 500,
        },
      );
    console.error(
      "[risks] detect failed:",
      err instanceof Error ? err.name : "error",
    );
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
