"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { cn } from "../ui/cn";
import { MarksList } from "./MyMarks";

type Tab = "toc" | "editions" | "marks";

/** Left column of a document: contents, editions and the reader's own marks. */
export default function LeftPanel({
  actId,
  toc,
  editions,
}: {
  actId: number;
  toc: ReactNode | null;
  editions: ReactNode;
}) {
  const t = useTranslations("Act");
  const [tab, setTab] = useState<Tab>(toc ? "toc" : "editions");
  // Phones: the panel folds under one button and folds back after a jump.
  const [open, setOpen] = useState(false);
  const tabs: [Tab, string][] = [
    ...(toc ? [["toc", t("contents")] as [Tab, string]] : []),
    ["editions", t("editions")],
    ["marks", t("marks")],
  ];
  return (
    <div
      className="flex flex-col gap-2"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a[href^='#']")) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="left-panel"
        onClick={() => setOpen((o) => !o)}
        className="border-fg flex items-center justify-between border-y-2 py-3 text-left font-semibold lg:hidden"
      >
        {tabs.map(([, label]) => label).join(" · ")}
        <span
          aria-hidden
          className={cn("text-muted transition-transform", open && "rotate-90")}
        >
          ▸
        </span>
      </button>
      <div
        id="left-panel"
        className={cn("flex-col gap-2 lg:flex", open ? "flex" : "hidden")}
      >
        <div
          role="tablist"
          aria-label={t("panel")}
          className="border-fg flex border-b-2"
        >
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`lp-${k}`}
              aria-selected={tab === k}
              aria-controls={`lp-${k}-panel`}
              onClick={() => setTab(k)}
              className={cn(
                "-mb-[2px] flex-1 border-b-[3px] px-1 py-2 text-center text-[13px] leading-tight",
                tab === k
                  ? "border-primary text-fg font-semibold"
                  : "text-muted hover:text-fg border-transparent",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {/* Panels stay mounted: the contents keeps following the text while hidden. */}
        {toc && (
          <div
            role="tabpanel"
            id="lp-toc-panel"
            aria-labelledby="lp-toc"
            hidden={tab !== "toc"}
          >
            {toc}
          </div>
        )}
        <div
          role="tabpanel"
          id="lp-editions-panel"
          aria-labelledby="lp-editions"
          hidden={tab !== "editions"}
        >
          {editions}
        </div>
        <div
          role="tabpanel"
          id="lp-marks-panel"
          aria-labelledby="lp-marks"
          hidden={tab !== "marks"}
        >
          <MarksList actId={actId} />
        </div>
      </div>
    </div>
  );
}
