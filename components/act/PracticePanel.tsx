"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { PracticeHit } from "@/lib/data/types";
import { formatDate } from "../format";
import { positionLang, positionText, topicOf } from "../practice/labels";
import { CloseIcon } from "../ui/icons";
import { ACT_CURRENT } from "./TocPanel";

/** Fired on window by the article counter «Практика: N»: show the decisions on this article. */
export const ACT_PRACTICE = "act:practice";

interface Data {
  total: number;
  hits: PracticeHit[];
}

type State =
  | { article: null }
  | { article: string; status: "loading" }
  | { article: string; status: "error" }
  | { article: string; status: "ok"; data: Data };

const WIDE = "(min-width: 80rem)";

/**
 * Court practice on the article in view: decisions of the Court of Cassation and the
 * Constitutional Court that cite it, legal positions first. Follows the scrollspy on wide
 * screens; the counter under an article title opens it as a sheet on phones.
 */
export default function PracticePanel({ actId }: { actId: number }) {
  const t = useTranslations("Practice");
  const locale = useLocale();
  const format = useFormatter();
  const [state, setState] = useState<State>({ article: null });
  const [sheet, setSheet] = useState(false);
  const cache = useRef(new Map<string, Data>());
  const wanted = useRef<string | null>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load(article: string) {
      wanted.current = article;
      const hit = cache.current.get(article);
      if (hit) return setState({ article, status: "ok", data: hit });
      setState({ article, status: "loading" });
      try {
        const res = await fetch(
          `/api/practice/norm?address=${actId}:art${encodeURIComponent(article)}`,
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
      timer = setTimeout(() => load(article), 300);
    };
    const onAsk = (e: Event) => {
      const article = (e as CustomEvent<{ article: string }>).detail.article;
      clearTimeout(timer);
      void load(article);
      if (matchMedia(WIDE).matches)
        box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      else setSheet(true);
    };
    window.addEventListener(ACT_CURRENT, onCurrent);
    window.addEventListener(ACT_PRACTICE, onAsk);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(ACT_CURRENT, onCurrent);
      window.removeEventListener(ACT_PRACTICE, onAsk);
    };
  }, [actId]);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  const heading = state.article
    ? t("onArticle", { article: state.article })
    : t("title");

  const body = (() => {
    if (!state.article)
      return <p className="text-muted py-2 text-[13px]">{t("pick")}</p>;
    if (state.status === "loading")
      return (
        <p aria-busy className="text-muted py-2 text-[13px]">
          {t("loading")}
        </p>
      );
    if (state.status === "error")
      return <p className="text-danger py-2 text-[13px]">{t("error")}</p>;
    const { hits, total } = state.data;
    if (!total)
      return <p className="text-muted py-2 text-[13px]">{t("none")}</p>;
    return (
      <div className="flex flex-col py-1 text-[13px]">
        <ul className="flex flex-col">
          {hits.map((h) => {
            const d = h.decision;
            const topic = topicOf(d, locale);
            const pos = h.positions[0];
            return (
              <li
                key={d.id}
                className="border-border border-b py-2.5 last:border-b-0"
              >
                <Link
                  href={`/practice/${d.id}`}
                  className="hover:text-primary flex flex-col gap-0.5"
                >
                  <span className="num text-muted text-xs">
                    {[
                      t(`court_${d.court}`),
                      d.chamber && t(`chamber_${d.chamber}`),
                      formatDate(format, d.date),
                      d.case_number,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    {h.part && (
                      <>
                        {" · "}
                        {t("part", { part: h.part })}
                      </>
                    )}
                  </span>
                  {(topic || d.title || d.subject) && (
                    <span
                      lang={topic && locale !== "hy" ? "ru" : "hy"}
                      className="line-clamp-2 leading-snug font-medium"
                    >
                      {topic || d.title || d.subject}
                    </span>
                  )}
                </Link>
                {pos && (
                  <p
                    lang={positionLang(locale)}
                    className="border-primary text-fg mt-1.5 line-clamp-5 border-l-2 pl-2 leading-snug"
                  >
                    {positionText(pos, locale)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {total > hits.length && (
          <p className="text-muted pt-2 text-xs">
            {t("more", { count: total - hits.length })}
          </p>
        )}
        <p className="text-muted pt-2 text-xs">{t("aiNote")}</p>
        <Link
          href={`/practice?act=${actId}&article=${encodeURIComponent(state.article)}`}
          className="text-primary pt-1 text-xs font-medium hover:underline"
        >
          {t("allOnArticle")}
        </Link>
      </div>
    );
  })();

  return (
    <>
      <section
        ref={box}
        aria-labelledby="rel-practice"
        aria-live="polite"
        className="flex scroll-mt-24 flex-col"
      >
        <h3
          id="rel-practice"
          className="border-border border-b pb-1.5 font-sans text-[13px] font-semibold"
        >
          {heading}
        </h3>
        {body}
      </section>
      {sheet && (
        <div
          className="fixed inset-0 z-40 xl:hidden"
          onClick={() => setSheet(false)}
        >
          <div className="absolute inset-0 bg-black/30" aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rel-practice-sheet"
            onClick={(e) => e.stopPropagation()}
            className="bg-surface border-fg absolute inset-x-0 bottom-0 max-h-[75dvh] overflow-y-auto border-t-2 px-4 pt-3 pb-6"
          >
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 id="rel-practice-sheet" className="font-semibold">
                {heading}
              </h2>
              <button
                type="button"
                onClick={() => setSheet(false)}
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
