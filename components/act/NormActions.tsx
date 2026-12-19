"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { citation, normFromAnchor, type CiteAct } from "@/lib/cite";
import { ASK_FRAGMENT, type AskFragmentDetail } from "../ask/AskPanel";
import { cn } from "../ui/cn";
import {
  BacklinkIcon,
  ChatIcon,
  CheckIcon,
  LinkIcon,
  QuoteIcon,
} from "../ui/icons";
import { isFollowed, toggleFollow, useFollows } from "@/lib/client/follows";
import { normKey } from "@/lib/monitoring/match";
import { ACT_MENTIONS } from "./MentionsPanel";
import { ACT_PRACTICE } from "./PracticePanel";
import { ACT_COMPARE_RF } from "./rf-event";

type Copied = "link" | "quote" | null;

/** Links inside a norm (other norms and acts it refers to), without its own number. */
function linksOf(
  el: HTMLElement,
): { href: string; text: string; external: boolean }[] {
  const seen = new Set<string>();
  const out: { href: string; text: string; external: boolean }[] = [];
  for (const a of el.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (a.closest("[data-norm-skip]")) continue;
    // Points of a part are norms of their own; their links belong to them.
    if (a.closest("[data-norm]") !== el) continue;
    const href = a.getAttribute("href")!;
    if (seen.has(href)) continue;
    seen.add(href);
    out.push({
      href,
      text: (a.textContent ?? "").trim(),
      external: a.target === "_blank",
    });
  }
  return out;
}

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
 * One menu for all norms of the page (a Civil Code has thousands): a small button follows the
 * norm under the pointer, the norm that has focus, or the one tapped on a phone, and opens the
 * norm's menu: where it is cited, what it refers to, ask the AI about it, copy a link or a quote.
 */
export default function NormActions({
  act,
  actId,
  ai,
  rf,
}: {
  act: CiteAct;
  actId: number;
  /** Show "Ask AI about this fragment" (a model is configured). */
  ai?: boolean;
  /** Articles with a Russian counterpart: «Как в России» (step 16). */
  rf?: string[];
}) {
  const t = useTranslations("Act");
  const tm = useTranslations("Monitor");
  const locale = useLocale();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState<Copied>(null);
  const [open, setOpen] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const handle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openRef = useRef(false);

  const place = useCallback((el: HTMLElement) => {
    // While the menu is open it stays with its norm.
    if (openRef.current) return;
    const r = el.getBoundingClientRect();
    const root = document.getElementById("act-text")?.getBoundingClientRect();
    const right = root ? root.right : r.right;
    setTarget(el);
    setPos({ top: r.top + window.scrollY, left: right + window.scrollX });
    setCopied(null);
  }, []);

  const close = useCallback((refocus = true) => {
    openRef.current = false;
    setOpen(false);
    setShowLinks(false);
    if (refocus) handle.current?.focus();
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
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      // Counters under article titles (lib/act-html.ts).
      const hub = el.closest<HTMLButtonElement>("[data-hub]");
      if (hub) {
        if (hub.dataset.hub === "practice")
          window.dispatchEvent(
            new CustomEvent(ACT_PRACTICE, {
              detail: { article: hub.dataset.article },
            }),
          );
        if (hub.dataset.hub === "mentions")
          window.dispatchEvent(
            new CustomEvent(ACT_MENTIONS, {
              detail: { article: hub.dataset.article },
            }),
          );
        const box = hub.getAttribute("aria-controls");
        const panel = box && document.getElementById(box);
        if (panel) {
          panel.hidden = !panel.hidden;
          hub.setAttribute("aria-expanded", String(!panel.hidden));
        }
        return;
      }
      // Touch: a tap on a norm's number shows the menu button there.
      const h = el.closest("[data-norm-handle]");
      const norm = normOf(e);
      if (h && norm && matchMedia("(hover: none)").matches) {
        e.preventDefault();
        place(norm);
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

  // Outside click and Escape close the menu; arrows move between its items.
  useEffect(() => {
    if (!open) return;
    const items = () => [
      ...(menu.current?.querySelectorAll<HTMLElement>(
        "[role=menuitem]:not([aria-disabled=true])",
      ) ?? []),
    ];
    items()[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (
        !menu.current?.contains(e.target as Node) &&
        e.target !== handle.current
      )
        close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close();
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const list = items();
      const i = list.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? i + 1 : i - 1;
      list[(next + list.length) % list.length]?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const anchor = target?.id ?? "";
  const norm = normFromAnchor(anchor);
  const follows = useFollows();
  // Monitoring follows an article of the act as such (base id), across editions (step 14).
  const followKey = norm?.article
    ? normKey(act.base ?? actId, norm.article)
    : null;
  const followed = followKey ? isFollowed(follows, "norms", followKey) : false;

  async function copyLink() {
    await copy(`${location.origin}/${locale}/acts/${actId}#${anchor}`);
    setCopied("link");
  }
  async function copyQuote() {
    if (!target || !norm) return;
    const ref = citation(norm, act);
    const o = act.lang === "en" ? "“" : "«";
    const c = act.lang === "en" ? "”" : "»";
    await copy(`${o}${quoteOf(target)}${c} (${ref})`);
    setCopied("quote");
  }
  function askAi() {
    if (!norm?.article) return;
    const detail: AskFragmentDetail = {
      question: t("fragmentQuestion", { ref: citation(norm, act) }),
      focus: `${actId}:art${norm.article}`,
    };
    close(false);
    window.dispatchEvent(new CustomEvent(ASK_FRAGMENT, { detail }));
  }

  if (!pos || !norm) return null;
  const links = open && target ? linksOf(target) : [];
  const item =
    "flex w-full items-center gap-2.5 rounded-[3px] px-2.5 py-1.5 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2 aria-disabled:text-muted aria-disabled:hover:bg-transparent";
  // Portalled to <body> so that page coordinates position it.
  return createPortal(
    <div
      className="absolute z-20 hidden font-sans md:block [@media(hover:none)]:block"
      style={{
        top: pos.top,
        left: `min(${pos.left + 8}px, calc(100vw - 3rem))`,
      }}
    >
      <button
        ref={handle}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("normActions")}
        title={t("normActions")}
        onClick={() => {
          if (open) return close();
          openRef.current = true;
          setOpen(true);
        }}
        className={cn(
          "bg-surface border-border text-muted hover:text-fg inline-flex size-8 items-center justify-center rounded-[4px] border",
          open && "border-fg text-fg",
        )}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="size-4"
          fill="currentColor"
        >
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={t("normActions")}
          className="bg-surface border-fg absolute top-9 right-0 w-72 rounded-[4px] border p-1 shadow-lg"
        >
          {norm.article && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                close(false);
                window.dispatchEvent(
                  new CustomEvent(ACT_MENTIONS, {
                    detail: { article: norm.article },
                  }),
                );
              }}
            >
              <BacklinkIcon className="size-4 shrink-0" />
              {t("menuMentions")}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            aria-disabled={links.length === 0}
            aria-expanded={links.length ? showLinks : undefined}
            className={item}
            onClick={() => links.length && setShowLinks((v) => !v)}
          >
            <LinkIcon className="size-4 shrink-0" />
            <span className="flex-1">{t("menuLinksFrom")}</span>
            <span className="num text-muted text-xs">{links.length}</span>
          </button>
          {showLinks && (
            <ul className="border-border mx-2 mb-1 max-h-56 overflow-y-auto border-l pl-2">
              {links.map((l) => (
                <li key={l.href}>
                  <a
                    role="menuitem"
                    href={l.href}
                    target={l.external ? "_blank" : undefined}
                    rel={l.external ? "noopener noreferrer" : undefined}
                    onClick={() => close(false)}
                    className="text-primary block rounded-[3px] px-2 py-1 text-[13px] hover:underline"
                  >
                    {l.text}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {followKey && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={followed}
              className={item}
              onClick={() => {
                toggleFollow("norms", followKey);
                close(false);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden
                className="size-4 shrink-0"
                fill={followed ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0" />
              </svg>
              {followed ? tm("unfollowNorm") : tm("followNorm")}
            </button>
          )}
          {ai && norm.article && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={askAi}
            >
              <ChatIcon className="size-4 shrink-0" />
              {t("menuAskAi")}
            </button>
          )}
          {norm.article && rf?.includes(norm.article) && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                close(false);
                window.dispatchEvent(
                  new CustomEvent(ACT_COMPARE_RF, {
                    detail: { article: norm.article },
                  }),
                );
              }}
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden
                className="size-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M4 7h11m0 0-3-3m3 3-3 3M20 17H9m0 0 3-3m-3 3 3 3" />
              </svg>
              {t("menuCompareRf")}
            </button>
          )}
          <div className="border-border my-1 border-t" />
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={copyLink}
          >
            {copied === "link" ? (
              <CheckIcon className="size-4 shrink-0 text-[var(--ok)]" />
            ) : (
              <LinkIcon className="size-4 shrink-0" />
            )}
            {copied === "link" ? t("copied") : t("copyLink")}
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={copyQuote}
          >
            {copied === "quote" ? (
              <CheckIcon className="size-4 shrink-0 text-[var(--ok)]" />
            ) : (
              <QuoteIcon className="size-4 shrink-0" />
            )}
            {copied === "quote" ? t("copied") : t("copyQuote")}
          </button>
          <span aria-live="polite" className="sr-only">
            {copied ? t("copied") : ""}
          </span>
        </div>
      )}
    </div>,
    document.body,
  );
}
