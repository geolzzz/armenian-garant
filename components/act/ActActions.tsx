"use client";

import type { TitleSet } from "../titles";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toggleBookmark, useBookmarks } from "@/lib/client/bookmarks";
import { isFollowed, toggleFollow, useFollows } from "@/lib/client/follows";
import { useStore, writeStore } from "@/lib/client/local-store";
import { buttonClass } from "../ui/Button";
import { cn } from "../ui/cn";
import { CheckIcon, DownloadIcon, LinkIcon, PrintIcon } from "../ui/icons";
import { ACT_LOADED } from "./ActChunks";

/** Prints once the whole text is in the page (long acts arrive in chunks). */
function printWhenLoaded(actId: number) {
  void actId;
  if (!document.querySelector("[data-chunks-pending]")) return window.print();
  window.addEventListener(ACT_LOADED, () => window.print(), { once: true });
}

const SCALES = [1, 2, 3, 4];

function setScale(n: number) {
  writeStore("lawScale", n);
  document.documentElement.dataset.lawScale = String(n);
}

/** Document actions: copy link, print, PDF (through the print dialog), DOCX, bookmark, text size. */
export default function ActActions({
  actId,
  baseId,
  title,
  number,
  lang,
  titles,
}: {
  actId: number;
  /** The act as such (base_id): monitoring follows it across editions (step 14). */
  baseId: number;
  title: string;
  titles?: TitleSet;
  number: string | null;
  lang: string;
}) {
  const t = useTranslations("Act");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const saved = useBookmarks().some((b) => b.id === actId);
  const tm = useTranslations("Monitor");
  const followed = isFollowed(useFollows(), "acts", baseId);
  const scale = useStore<number>("lawScale", 2);

  async function copyLink() {
    const url = `${location.origin}${location.pathname}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt(t("copyDocLink"), url);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  const btn = buttonClass("secondary", "sm");
  return (
    <div
      role="toolbar"
      aria-label={t("normActions")}
      className="flex flex-wrap items-center gap-2 font-sans print:hidden"
    >
      <button type="button" onClick={copyLink} className={btn}>
        {copied ? (
          <CheckIcon className="size-4 text-[var(--ok)]" />
        ) : (
          <LinkIcon className="size-4" />
        )}
        {copied ? t("copied") : t("copyDocLink")}
      </button>
      <button
        type="button"
        onClick={() => printWhenLoaded(actId)}
        className={btn}
      >
        <PrintIcon className="size-4" />
        {t("print")}
      </button>
      <button
        type="button"
        aria-pressed={saved}
        onClick={() =>
          toggleBookmark({ id: actId, title, titles, number, lang })
        }
        className={cn(btn, saved && "border-primary text-primary")}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="size-4"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M6 4h12v16l-6-4-6 4V4Z" />
        </svg>
        {saved ? t("bookmarked") : t("bookmark")}
      </button>
      <button
        type="button"
        aria-pressed={followed}
        onClick={() => toggleFollow("acts", baseId)}
        className={cn(btn, followed && "border-primary text-primary")}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="size-4"
          fill={followed ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0" />
        </svg>
        {followed ? tm("following") : tm("followAct")}
      </button>
      <div
        role="group"
        aria-label={t("textSize")}
        className="border-border-strong flex overflow-hidden rounded-[4px] border"
      >
        <button
          type="button"
          onClick={() => setScale(Math.max(SCALES[0], scale - 1))}
          disabled={scale <= SCALES[0]}
          aria-label={t("textSmaller")}
          title={t("textSmaller")}
          className="hover:bg-surface-2 px-2.5 py-1 text-sm disabled:opacity-40"
        >
          A−
        </button>
        <button
          type="button"
          onClick={() =>
            setScale(Math.min(SCALES[SCALES.length - 1], scale + 1))
          }
          disabled={scale >= SCALES[SCALES.length - 1]}
          aria-label={t("textLarger")}
          title={t("textLarger")}
          className="border-border-strong hover:bg-surface-2 border-l px-2.5 py-1 text-base disabled:opacity-40"
        >
          A+
        </button>
      </div>
      <span className="text-muted ml-1 text-sm">{t("download")}:</span>
      <button
        type="button"
        onClick={() => printWhenLoaded(actId)}
        title={t("pdfHint")}
        className={btn}
      >
        <DownloadIcon className="size-4" />
        {t("downloadPdf")}
      </button>
      <a
        href={`/api/acts/${actId}/docx?locale=${locale}`}
        className={btn}
        download
      >
        <DownloadIcon className="size-4" />
        {t("downloadDocx")}
      </a>
    </div>
  );
}
