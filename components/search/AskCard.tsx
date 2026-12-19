"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { AskAnswer, AskEvent } from "@/lib/ai/schema";

type State =
  | { s: "loading"; draft: string }
  | { s: "ok"; answer: AskAnswer }
  | { s: "none" }
  | { s: "failed" };

/**
 * The AI lawyer's short answer as a card on top of the search results (a question in plain
 * words). Only checked citations are shown; the full answer is on /ask.
 */
export default function AskCard({ q }: { q: string }) {
  const t = useTranslations("Search");
  const locale = useLocale();
  const [state, setState] = useState<State>({ s: "loading", draft: "" });

  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q, locale, clarify: false }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) return setState({ s: "failed" });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as AskEvent;
          if (e.t === "draft") setState({ s: "loading", draft: e.short });
          else if (
            e.t === "status" &&
            (e.step === "retry" || e.step === "recheck")
          )
            setState({ s: "loading", draft: "" });
          else if (e.t === "error") return setState({ s: "failed" });
          else if (e.t === "done")
            return setState(
              e.answer.status === "ok"
                ? { s: "ok", answer: e.answer }
                : { s: "none" },
            );
        }
      }
      setState({ s: "failed" });
    })().catch(() => {
      if (!ctl.signal.aborted) setState({ s: "failed" });
    });
    return () => ctl.abort();
  }, [q, locale]);

  if (state.s === "failed" || state.s === "none") return null;
  const strip = (x: string) => x.replace(/\s*\[\d+\](?:\[\d+\])*/g, "");

  return (
    <section
      aria-labelledby="ask-card-h"
      aria-busy={state.s === "loading"}
      className="border-primary bg-primary-soft/60 flex flex-col gap-3 rounded-[4px] border-l-4 px-4 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ask-card-h" className="display text-lg">
          {t("askCardTitle")}
        </h2>
        <Link
          href={`/ask?q=${encodeURIComponent(q)}`}
          className="text-primary text-sm font-medium hover:underline"
        >
          {t("askCardMore")}
        </Link>
      </div>
      {state.s === "loading" ? (
        <>
          <p className="text-muted text-sm" role="status">
            {t("askCardLoading")}
          </p>
          {state.draft && <p className="text-fg/70">{strip(state.draft)}</p>}
        </>
      ) : (
        <>
          <p className="font-medium">{strip(state.answer.short)}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {state.answer.citations.slice(0, 4).map((c) => (
              <li key={c.n}>
                <a href={c.href} className="text-primary hover:underline">
                  {c.label}
                </a>
              </li>
            ))}
          </ul>
          <p className="text-muted text-xs">{t("askCardNote")}</p>
        </>
      )}
    </section>
  );
}
