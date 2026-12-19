"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { Mention } from "@/lib/xref/backlinks";
import { CloseIcon } from "../ui/icons";
import { ACT_CURRENT } from "./TocPanel";

/** Fired on window by the norm toolbar: show where this article is cited (opens a sheet on phones). */
export const ACT_MENTIONS = "act:mentions";

interface Data {
  total: number;
  inThisAct: Mention[];
  inOtherActs: Mention[];
}

type State =
  | { article: null }
  | { article: string; status: "loading" }
  | { article: string; status: "error" }
  | { article: string; status: "ok"; data: Data };

/** The panel sits in the right column from this width; below it the toolbar opens a sheet. */
const WIDE = "(min-width: 80rem)";

function groupByAct(list: Mention[]) {
  const out = new Map<number, Mention[]>();
  for (const m of list) out.set(m.actId, [...(out.get(m.actId) ?? []), m]);
  return [...out.values()];
}

/**
 * Where the article in view is cited, in this act and in the rest of the working set.
 * Follows the scrollspy on wide screens; on phones the norm toolbar asks for it explicitly.
 */
export default function MentionsPanel({ actId }: { actId: number }) {
  const t = useTranslations("Act");
  const [state, setState] = useState<State>({ article: null });
  const [sheet, setSheet] = useState(false);
  const cache = useRef(new Map<string, Data>());
  const wanted = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load(article: string) {
      wanted.current = article;
      const hit = cache.current.get(article);
      if (hit) return setState({ article, status: "ok", data: hit });
      setState({ article, status: "loading" });
      try {
        const res = await fetch(
          `/api/acts/${actId}/mentions?article=${encodeURIComponent(article)}`,
        );
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as Data;
        cache.current.set(article, data);
        if (wanted.current === article)
          setState({ article, status: "ok", data });
      } catch {
        if (wanted.current === article) setState({ article, status: "error" });
      }
    }

    const onCurrent = (e: Event) => {
      const article = (e as CustomEvent<{ article: string | null }>).detail
        .article;
      if (!article || !matchMedia(WIDE).matches) return;
      clearTimeout(timer);
      timer = setTimeout(() => load(article), 250);
    };
    const onAsk = (e: Event) => {
      const article = (e as CustomEvent<{ article: string }>).detail.article;
      clearTimeout(timer);
      void load(article);
      if (!matchMedia(WIDE).matches) setSheet(true);
    };
    window.addEventListener(ACT_CURRENT, onCurrent);
    window.addEventListener(ACT_MENTIONS, onAsk);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(ACT_CURRENT, onCurrent);
      window.removeEventListener(ACT_MENTIONS, onAsk);
    };
  }, [actId]);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  const close = () => setSheet(false);

  const heading = state.article
    ? t("mentionsOf", { article: state.article })
    : t("mentions");

  const body = (() => {
    if (!state.article)
      return <p className="text-muted py-2 text-[13px]">{t("mentionsPick")}</p>;
    if (state.status === "loading")
      return (
        <p aria-busy className="text-muted py-2 text-[13px]">
          {t("mentionsLoading")}
        </p>
      );
    if (state.status === "error")
      return (
        <p className="text-danger py-2 text-[13px]">{t("mentionsWarm")}</p>
      );
    const { inThisAct, inOtherActs, total } = state.data;
    if (!total)
      return <p className="text-muted py-2 text-[13px]">{t("mentionsNone")}</p>;
    return (
      <div className="flex flex-col gap-3 py-2 text-[13px]">
        {inThisAct.length > 0 && (
          <div>
            <p className="text-muted mb-1 text-xs">{t("inThisAct")}</p>
            <p className="num flex flex-wrap gap-x-2 gap-y-1">
              {inThisAct.map((m) =>
                m.actId === actId ? (
                  <a
                    key={`${m.article}-${m.anchor}`}
                    href={`#art-${m.article}`}
                    onClick={close}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    {t("article", { number: m.article ?? "" })}
                  </a>
                ) : (
                  <Link
                    key={`${m.actId}-${m.article}-${m.anchor}`}
                    href={`/acts/${m.actId}#art-${m.article}`}
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    {t("article", { number: m.article ?? "" })}
                  </Link>
                ),
              )}
            </p>
          </div>
        )}
        {inOtherActs.length > 0 && (
          <div>
            <p className="text-muted mb-1 text-xs">{t("inOtherActs")}</p>
            <ul className="flex flex-col">
              {groupByAct(inOtherActs).map((list) => (
                <li
                  key={list[0].actId}
                  className="border-border border-b py-2 last:border-b-0"
                >
                  <Link
                    href={`/acts/${list[0].actId}`}
                    lang={list[0].lang}
                    className="hover:text-primary line-clamp-2 leading-snug font-medium"
                  >
                    {list[0].title}
                  </Link>
                  <span className="num mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                    {list
                      .filter((m) => m.article)
                      .map((m) => (
                        <Link
                          key={`${m.article}-${m.anchor}`}
                          href={`/acts/${m.actId}#art-${m.article}`}
                          className="text-primary underline-offset-2 hover:underline"
                        >
                          {t("article", { number: m.article! })}
                        </Link>
                      ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  })();

  return (
    <>
      <section
        aria-labelledby="rel-mentions"
        aria-live="polite"
        className="flex flex-col"
      >
        <h3
          id="rel-mentions"
          className="border-border border-b pb-1.5 font-sans text-[13px] font-semibold"
        >
          {heading}
        </h3>
        {body}
      </section>
      {sheet && (
        <div className="fixed inset-0 z-40 xl:hidden" onClick={close}>
          <div className="absolute inset-0 bg-black/30" aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rel-mentions-sheet"
            onClick={(e) => e.stopPropagation()}
            className="bg-surface border-fg absolute inset-x-0 bottom-0 max-h-[70dvh] overflow-y-auto border-t-2 px-4 pt-3 pb-6"
          >
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 id="rel-mentions-sheet" className="font-semibold">
                {heading}
              </h2>
              <button
                type="button"
                onClick={close}
                autoFocus
                aria-label={t("close")}
                className="text-muted hover:text-fg inline-flex size-9 items-center justify-center rounded-[3px]"
              >
                <CloseIcon className="size-5" />
              </button>
            </div>
            {body}
          </div>
        </div>
      )}
    </>
  );
}
