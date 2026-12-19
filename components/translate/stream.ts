import type { TranslateEvent } from "@/lib/ai/schema";
import type { Lang } from "@/lib/data/types";

/** Calls /api/translate and reports each translated piece as it arrives. */
export async function streamTranslate(
  text: string,
  to: Lang,
  signal: AbortSignal,
  on: (e: TranslateEvent) => void,
): Promise<void> {
  const r = await fetch("/api/translate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, to }),
    signal,
  });
  if (!r.ok || !r.body) {
    const e = (await r.json().catch(() => null)) as TranslateEvent | null;
    on(e?.t === "error" ? e : { t: "error", code: "failed" });
    return;
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) on(JSON.parse(line) as TranslateEvent);
    }
  }
}

/** Default target: the interface language, unless the text is already in it. */
export function defaultTarget(textLang: Lang, locale: Lang): Lang {
  if (textLang !== locale) return locale;
  return locale === "hy" ? "ru" : "hy";
}

/** Script of a text: Armenian, Cyrillic or Latin (same rule as the search index). */
export function textLang(text: string): Lang {
  const hy = (text.match(/[Ա-֏]/g) ?? []).length;
  const ru = (text.match(/[Ѐ-ӿ]/g) ?? []).length;
  const en = (text.match(/[A-Za-z]/g) ?? []).length;
  if (hy >= ru && hy >= en) return "hy";
  return ru >= en ? "ru" : "en";
}
