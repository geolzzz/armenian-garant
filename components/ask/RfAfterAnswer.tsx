"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { VerifiedCitation } from "@/lib/ai/schema";
import type { Lang } from "@/lib/data/types";
import {
  fetchRfCompare,
  RfComparison,
  RfNotice,
  type RfOk,
} from "../act/RfComparison";

/** At most this many cited Armenian articles are compared (each comparison is a model call). */
const MAX_TRIED = 3;
const MAX_SHOWN = 2;

/** Cited articles in order of first citation: "233594:art113". */
export function citedArticles(citations: VerifiedCitation[]): string[] {
  const out: string[] = [];
  for (const c of citations) {
    const m = c.address.match(/^(\d+):art([^:]+)/);
    if (!m) continue;
    const a = `${m[1]}:art${m[2]}`;
    if (!out.includes(a)) out.push(a);
  }
  return out;
}

/**
 * Step 16, «Сравнить с РФ» mode: after the answer under Armenian law, the cited articles that have
 * a Russian counterpart are compared with it. The answer itself stays an answer under Armenian law.
 */
export default function RfAfterAnswer({
  citations,
}: {
  citations: VerifiedCitation[];
}) {
  const t = useTranslations("CompareRf");
  const locale = useLocale() as Lang;
  const [state, setState] = useState<{
    done: boolean;
    found: RfOk[];
    error: boolean;
  }>({ done: false, found: [], error: false });

  useEffect(() => {
    const c = new AbortController();
    (async () => {
      const found: RfOk[] = [];
      let error = false;
      for (const a of citedArticles(citations).slice(0, MAX_TRIED)) {
        if (found.length >= MAX_SHOWN) break;
        try {
          const res = await fetchRfCompare(a, locale, c.signal);
          if (res.status === "ok") {
            found.push(res);
            setState({ done: false, found: [...found], error });
          } else if (res.status !== "none") error = true;
        } catch {
          return; // aborted
        }
      }
      setState({ done: true, found, error });
    })();
    return () => c.abort();
  }, [citations, locale]);

  return (
    <section
      aria-labelledby="ask-rf-title"
      aria-busy={!state.done}
      className="border-fg flex flex-col gap-4 border-t-2 pt-4"
    >
      <h3 id="ask-rf-title" className="font-sans text-base font-bold">
        {t("askTitle")}
      </h3>
      {state.found.map((d) => (
        <div key={d.ra.address} className="flex flex-col gap-3">
          <p className="text-sm font-semibold">
            {t("askArticle", { article: d.ra.address.split(":art")[1] })}{" "}
            <span lang="hy" className="font-normal">
              {d.ra.title}
            </span>
          </p>
          <RfComparison
            data={d}
            locale={locale}
            headingLevel={4}
            idPrefix={`ask-rf-${d.ra.address.replace(/\W/g, "-")}`}
          />
        </div>
      ))}
      {!state.done && <p className="text-muted text-sm">{t("loading")}</p>}
      {state.done && !state.found.length && (
        <p
          className={state.error ? "text-danger text-sm" : "text-muted text-sm"}
        >
          {state.error ? t("error_failed") : t("askNone")}
        </p>
      )}
      {state.found[0] && <RfNotice data={state.found[0]} locale={locale} />}
    </section>
  );
}
