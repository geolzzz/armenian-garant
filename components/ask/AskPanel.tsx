"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "../ui/Button";
import { ChatIcon, CloseIcon } from "../ui/icons";
import AskChat from "./AskChat";

/** Fired on window by a norm's menu: open the panel with a question about that norm. */
export const ASK_FRAGMENT = "ask:fragment";
export interface AskFragmentDetail {
  question: string;
  focus: string;
}

/** "Ask AI" in a document card: a side panel with the AI lawyer limited to this act. */
export default function AskPanel({ actId }: { actId: number }) {
  const t = useTranslations("Ask");
  const [open, setOpen] = useState(false);
  const [seed, setSeed] = useState<
    (AskFragmentDetail & { key: number }) | undefined
  >(undefined);

  useEffect(() => {
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent<AskFragmentDetail>).detail;
      setSeed({ ...d, key: Date.now() });
      setOpen(true);
    };
    window.addEventListener(ASK_FRAGMENT, onAsk);
    return () => window.removeEventListener(ASK_FRAGMENT, onAsk);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className={buttonClass("secondary", "sm")}
      >
        <ChatIcon className="size-4" />
        {t("askAi")}
      </button>
      {open && (
        <div className="fixed inset-0 z-40 print:hidden">
          <div
            aria-hidden
            className="absolute inset-0 bg-black/30"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-panel-title"
            className="bg-bg border-fg absolute inset-y-0 right-0 flex w-full max-w-[34rem] flex-col border-l-2"
          >
            <div className="border-border flex items-start justify-between gap-3 border-b px-4 py-3">
              <div>
                <h2 id="ask-panel-title" className="font-semibold">
                  {t("askAboutAct")}
                </h2>
                <p className="text-muted text-xs">{t("panelLead")}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("close")}
                className="text-muted hover:text-fg inline-flex size-9 shrink-0 items-center justify-center rounded-[3px]"
              >
                <CloseIcon className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-4">
              <AskChat actId={actId} compact seed={seed} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
