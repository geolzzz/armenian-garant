"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { citation, normFromAnchor, type CiteAct } from "@/lib/cite";
import { BacklinkIcon, CheckIcon, LinkIcon, QuoteIcon } from "../ui/icons";
import { ACT_MENTIONS } from "./MentionsPanel";

type Copied = "link" | "quote" | null;

/** Text of a norm without its number label and controls, whitespace collapsed. */
function quoteOf(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("[data-norm-skip]").forEach((n) => n.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older browsers and non-secure origins: a hidden textarea.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/**
 * One toolbar for all norms of the page (a Civil Code has thousands): it follows the norm under
 * the pointer, the norm that has focus, or the one tapped on a phone, and copies a link to it or
 * its text with the act's requisites.
 */
export default function NormActions({
  act,
  actId,
}: {
  act: CiteAct;
  actId: number;
}) {
  const t = useTranslations("Act");
  const locale = useLocale();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState<Copied>(null);
  const bar = useRef<HTMLDivElement>(null);

  const place = useCallback((el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const root = document.getElementById("act-text")?.getBoundingClientRect();
    const right = root ? root.right : r.right;
    setTarget(el);
    setPos({ top: r.top + window.scrollY, left: right + window.scrollX });
    setCopied(null);
  }, []);

  useEffect(() => {
    const root = document.getElementById("act-text");
    if (!root) return;
    const normOf = (e: Event) =>
      (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-norm]");
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = normOf(e);
      if (el) place(el);
    };
    const onFocus = (e: FocusEvent) => {
      const el = normOf(e);
      if (el) place(el);
    };
    // Touch: a tap on a norm's number shows the toolbar there.
    const onClick = (e: MouseEvent) => {
      const handle = (e.target as HTMLElement).closest("[data-norm-handle]");
      const el = normOf(e);
      if (handle && el && matchMedia("(hover: none)").matches) {
        e.preventDefault();
        place(el);
      }
    };
    root.addEventListener("pointerover", onOver);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("click", onClick);
    return () => {
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("focusin", onFocus);
      root.removeEventListener("click", onClick);
    };
  }, [place]);

  const anchor = target?.id ?? "";
  const norm = normFromAnchor(anchor);

  async function copyLink() {
    await copy(`${location.origin}/${locale}/acts/${actId}#${anchor}`);
    setCopied("link");
  }
  async function copyQuote() {
    if (!target || !norm) return;
    const ref = citation(norm, act);
    const open = act.lang === "en" ? "“" : "«";
    const close = act.lang === "en" ? "”" : "»";
    await copy(`${open}${quoteOf(target)}${close} (${ref})`);
    setCopied("quote");
  }

  if (!pos || !norm) return null;
  const btn =
    "inline-flex size-8 items-center justify-center rounded-[3px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:text-fg";
  // Portalled to <body> so that page coordinates position it.
  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label={t("normActions")}
      className="bg-surface border-border absolute z-10 hidden flex-col gap-0.5 rounded-[4px] border p-0.5 md:flex [@media(hover:none)]:flex"
      style={{
        top: pos.top,
        left: `min(${pos.left + 8}px, calc(100vw - 3rem))`,
      }}
    >
      <button
        type="button"
        onClick={copyLink}
        className={btn}
        title={t("copyLink")}
        aria-label={t("copyLink")}
      >
        {copied === "link" ? (
          <CheckIcon className="size-4 text-[var(--ok)]" />
        ) : (
          <LinkIcon className="size-4" />
        )}
      </button>
      <button
        type="button"
        onClick={copyQuote}
        className={btn}
        title={t("copyQuote")}
        aria-label={t("copyQuote")}
      >
        {copied === "quote" ? (
          <CheckIcon className="size-4 text-[var(--ok)]" />
        ) : (
          <QuoteIcon className="size-4" />
        )}
      </button>
      {norm.article && (
        <button
          type="button"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent(ACT_MENTIONS, {
                detail: { article: norm.article },
              }),
            )
          }
          className={btn}
          title={t("showMentions")}
          aria-label={t("showMentions")}
        >
          <BacklinkIcon className="size-4" />
        </button>
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? t("copied") : ""}
      </span>
    </div>,
    document.body,
  );
}
