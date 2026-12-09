"use client";

import { normShort } from "@/lib/cite";
import { localTitle } from "../titles";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ARTICLE } from "@/components/act/labels";
import Highlighted from "@/components/search/Highlighted";
import { Link } from "@/i18n/navigation";
import type { Lang } from "@/lib/data/types";
import type { AiSearchResult } from "@/lib/ai/search";
import { queryStringOf } from "@/lib/search/params";

type State =
  { s: "loading" } | { s: "ok"; res: AiSearchResult } | { s: "failed" };

/**
 * Shown above the regular results when the query reads like a question: the model rewrites it
 * into Armenian keyword queries and the index finds articles by them.
 */
export default function AiSearch({ q }: { q: string }) {
  const t = useTranslations("Search");
  const locale = useLocale() as Lang;
  const [state, setState] = useState<State>({ s: "loading" });

  useEffect(() => {
    // The page mounts a fresh component for each query (key={q}), so the state starts "loading".
    const ctl = new AbortController();
    fetch(`/api/search/ai?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setState({ s: "ok", res: (await r.json()) as AiSearchResult });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setState({ s: "failed" });
      });
    return () => ctl.abort();
  }, [q]);

  return (
    <section
      aria-labelledby="ai-search-h"
      aria-busy={state.s === "loading"}
      className="border-border-strong flex flex-col gap-3 border-l-4 py-1 pl-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ai-search-h" className="display text-lg">
          {t("aiTitle")}
        </h2>
        <Link
          href={`/ask?q=${encodeURIComponent(q)}`}
          className="text-primary text-sm font-medium hover:underline"
        >
          {t("aiAsk")}
        </Link>
      </div>

      {state.s === "loading" && (
        <p className="text-muted text-sm" role="status">
          {t("aiLoading")}
        </p>
      )}
      {state.s === "failed" && (
        <p className="text-muted text-sm" role="status">
          {t("aiFailed")}
        </p>
      )}
      {state.s === "ok" && (
        <>
          {state.res.related.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1.5 text-sm">
              <span className="text-muted">{t("related")}</span>
              {state.res.related.map((x) => (
                <Link
                  key={x}
                  href={`/search?${queryStringOf({ q: x })}`}
                  className="bg-primary-soft hover:border-primary rounded-full border border-transparent px-3 py-0.5"
                >
                  {x}
                </Link>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span className="text-muted">{t("aiQueries")}</span>
            {state.res.queries.slice(0, 6).map((x) => (
              <Link
                key={x}
                href={`/search?${queryStringOf({ q: x })}`}
                className="border-border-strong hover:border-fg rounded-[3px] border px-2 py-0.5"
              >
                {x}
              </Link>
            ))}
          </div>
          {state.res.hits.length === 0 ? (
            <p className="text-muted text-sm">{t("aiNothing")}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {state.res.hits.map((h) => {
                const href = `/acts/${h.actId}#${h.anchor}`;
                const actTitle = localTitle({ ...h.act.titles, [h.act.lang]: h.act.title }, locale as "hy" | "ru" | "en", h.act.title).text;
                return (
                  <li
                    key={h.id}
                    className="sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-x-4"
                  >
                    <Link
                      href={href}
                      className="text-primary num text-sm font-semibold hover:underline sm:pt-0.5 sm:text-right"
                    >
                      {/^\d/.test(h.label)
                        ? normShort({ article: h.label }, locale as "hy" | "ru" | "en")
                        : h.label}
                    </Link>
                    <div className="min-w-0">
                      <Link
                        href={href}
                        lang={h.act.lang}
                        className="font-medium hover:underline"
                      >
                        <Highlighted segments={h.title} />
                      </Link>
                      <p className="text-muted text-sm">
                        {actTitle}
                        {h.act.number && (
                          <span className="num ml-2">{h.act.number}</span>
                        )}
                      </p>
                      {h.snippet.length > 0 && (
                        <p
                          lang={h.act.lang}
                          className="prose-law text-muted mt-0.5 text-[15px] leading-relaxed"
                        >
                          <Highlighted segments={h.snippet} />
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="text-muted text-xs">{t("aiNote")}</p>
        </>
      )}
    </section>
  );
}
