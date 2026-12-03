"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "../ui/Button";
import { CheckIcon, DownloadIcon, LinkIcon, PrintIcon } from "../ui/icons";
import { ACT_LOADED } from "./ActChunks";

/** Prints once the whole text is in the page (long acts arrive in chunks). */
function printWhenLoaded(actId: number) {
  void actId;
  if (!document.querySelector("[data-chunks-pending]")) return window.print();
  window.addEventListener(ACT_LOADED, () => window.print(), { once: true });
}

/** Document actions: copy link, print, PDF (through the print dialog), DOCX. */
export default function ActActions({ actId }: { actId: number }) {
  const t = useTranslations("Act");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);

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
