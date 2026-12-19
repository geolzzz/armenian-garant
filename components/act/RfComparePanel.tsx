"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/data/types";
import { CloseIcon } from "../ui/icons";
import { ACT_COMPARE_RF } from "./rf-event";
import {
  fetchRfCompare,
  RfComparison,
  RfNotice,
  type RfOk,
  type RfStatus,
} from "./RfComparison";

type State =
  | { article: null }
  | { article: string; status: "loading" }
  | { article: string; status: Exclude<RfStatus, "ok"> }
  | { article: string; status: "ok"; data: RfOk };

/**
 * Step 16. «Как в России»: opened from the norm menu, a side panel with the Armenian article
 * compared with the Russian articles on the same matter. Russian law is for comparison only.
 */
export default function RfComparePanel({ actId }: { actId: number }) {
  const t = useTranslations("CompareRf");
  const locale = useLocale() as Lang;
  const [state, setState] = useState<State>({ article: null });
  const cache = useRef(new Map<string, RfOk>());
  const wanted = useRef<string | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    async function load(article: string) {
      wanted.current = article;
      const hit = cache.current.get(article);
      if (hit) return setState({ article, status: "ok", data: hit });
      setState({ article, status: "loading" });
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      try {
        const res = await fetchRfCompare(
          `${actId}:art${article}`,
          locale,
          c.signal,
        );
        if (wanted.current !== article) return;
        if (res.status === "ok") {
          cache.current.set(article, res);
          setState({ article, status: "ok", data: res });
        } else setState({ article, status: res.status });
      } catch {
        // Aborted: a newer request or the panel was closed.
      }
    }
    const onAsk = (e: Event) => {
      opener.current = document.activeElement;
      void load((e as CustomEvent<{ article: string }>).detail.article);
    };
    window.addEventListener(ACT_COMPARE_RF, onAsk);
    return () => {
      ctrl.current?.abort();
      window.removeEventListener(ACT_COMPARE_RF, onAsk);
    };
  }, [actId, locale]);

  const open = state.article !== null;

  function close() {
    wanted.current = null;
    ctrl.current?.abort();
    setState({ article: null });
    (opener.current as HTMLElement | null)?.focus?.();
  }

  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const data = state.status === "ok" ? state.data : null;

  return (
    <div className="fixed inset-0 z-40 font-sans print:hidden">
      <div
        aria-hidden
        className="absolute inset-0 bg-black/30"
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rf-compare-title"
        className="bg-bg border-fg absolute inset-y-0 right-0 flex w-full max-w-[44rem] flex-col border-l-2"
      >
        <div className="border-border flex items-start justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <h2 id="rf-compare-title" className="font-semibold">
              {t("title", { article: state.article })}
            </h2>
            {data && (
              <p lang="hy" className="text-muted truncate text-xs">
                {data.ra.title}
              </p>
            )}
          </div>
          <button
            ref={closeBtn}
            type="button"
            onClick={close}
            aria-label={t("close")}
            className="text-muted hover:text-fg inline-flex size-9 shrink-0 items-center justify-center rounded-[3px]"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>
        <div
          aria-live="polite"
          aria-busy={state.status === "loading"}
          className="flex-1 overflow-y-auto px-4 py-4"
        >
          {state.status === "loading" && (
            <p className="text-muted text-sm">{t("loading")}</p>
          )}
          {state.status !== "loading" && state.status !== "ok" && (
            <p
              className={
                state.status === "none"
                  ? "text-muted text-sm"
                  : "text-danger text-sm"
              }
            >
              {t(`error_${state.status}`)}
            </p>
          )}
          {data && (
            <RfComparison data={data} locale={locale} onNavigate={close} />
          )}
        </div>
        {data && (
          <RfNotice
            data={data}
            locale={locale}
            className="border-border border-t px-4 py-3"
          />
        )}
      </div>
    </div>
  );
}
