"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/data/types";
import { cn } from "../ui/cn";
import { CloseIcon } from "../ui/icons";
import { ACT_MARK, SWATCH } from "../act/MyMarks";
import { MARK_COLORS } from "../act/marks";
import { defaultTarget, streamTranslate, textLang } from "./stream";

const MIN = 2;
const MAX = 3000;
const LANGS: Lang[] = ["hy", "ru", "en"];

/** Text selected on the page (outside form fields and this popup), with its position. */
function currentSelection(): {
  text: string;
  x: number;
  y: number;
  inAct: boolean;
} | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const text = sel.toString().trim();
  if (text.length < MIN || text.length > MAX) return null;
  const node = sel.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  if (
    el?.closest(
      "input, textarea, [contenteditable], [data-selection-translate]",
    )
  )
    return null;
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  return {
    text,
    // Text of a document can also be marked (components/act/MyMarks.tsx).
    inAct: !!el?.closest("#act-text"),
    x: Math.min(
      Math.max(rect.left + rect.width / 2, 60),
      window.innerWidth - 60,
    ),
    y:
      rect.bottom + 8 > window.innerHeight - 48
        ? rect.top - 44
        : rect.bottom + 8,
  };
}

/** A "Translate" button over selected text; opens an unofficial AI translation of the fragment. */
export default function SelectionTranslate() {
  const t = useTranslations("Translate");
  const tl = useTranslations("Lang");
  const tc = useTranslations("Act");
  const locale = useLocale() as Lang;
  const [sel, setSel] = useState<ReturnType<typeof currentSelection>>(null);
  const [palette, setPalette] = useState(false);
  const [open, setOpen] = useState<{ text: string; to: Lang } | null>(null);
  const [out, setOut] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(
    "idle",
  );
  const [warn, setWarn] = useState(false);
  const [error, setError] = useState("");
  const ctrl = useRef<AbortController | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let timer = 0;
    const update = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setSel(currentSelection());
        setPalette(false);
      }, 200);
    };
    const hide = () => setSel(null);
    document.addEventListener("selectionchange", update);
    window.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => () => ctrl.current?.abort(), []);

  function close() {
    ctrl.current?.abort();
    setOpen(null);
    setState("idle");
  }

  async function run(text: string, to: Lang) {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setOpen({ text, to });
    setSel(null);
    setOut("");
    setWarn(false);
    setError("");
    setState("busy");
    let failed = false;
    try {
      await streamTranslate(text, to, c.signal, (ev) => {
        if (ev.t === "chunk") {
          setOut((o) => (o ? `${o}\n${ev.text}` : ev.text));
          if (!ev.checked) setWarn(true);
        } else if (ev.t === "error") {
          failed = true;
          setError(
            ev.code === "rate_limited" ? t("errorRate") : t("errorFailed"),
          );
        }
      });
      if (!c.signal.aborted) setState(failed ? "error" : "done");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError(t("errorFailed"));
      setState("error");
    }
  }

  return (
    <div data-selection-translate>
      {sel && !open && (
        <div
          // Keep the selection: a mousedown on the bar would otherwise clear it first.
          onMouseDown={(e) => e.preventDefault()}
          style={{ left: sel.x, top: sel.y }}
          className="bg-fg text-bg fixed z-40 flex -translate-x-1/2 items-center gap-0.5 rounded-[4px] p-0.5 font-sans text-sm font-semibold shadow-md print:hidden"
        >
          <button
            type="button"
            onClick={() =>
              run(sel.text, defaultTarget(textLang(sel.text), locale))
            }
            className="rounded-[3px] px-2.5 py-1 hover:bg-white/15"
          >
            {t("selectionButton")}
          </button>
          {sel.inAct && !palette && (
            <button
              type="button"
              onClick={() => setPalette(true)}
              className="rounded-[3px] px-2.5 py-1 hover:bg-white/15"
            >
              {t("mark")}
            </button>
          )}
          {sel.inAct && palette && (
            <div
              role="group"
              aria-label={t("mark")}
              className="flex gap-1 px-1.5"
            >
              {MARK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={t("markAs", { color: tc(`color_${c}`) })}
                  onClick={() => {
                    window.dispatchEvent(
                      new CustomEvent(ACT_MARK, { detail: { color: c } }),
                    );
                    setSel(null);
                    setPalette(false);
                  }}
                  className={cn(
                    "size-5 rounded-full border border-white/40",
                    SWATCH[c],
                  )}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby="sel-tr-title"
          className="border-fg bg-surface fixed inset-x-3 bottom-3 z-50 flex max-h-[70vh] flex-col rounded-[4px] border-2 shadow-xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[30rem] print:hidden"
        >
          <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-2">
            <h2 id="sel-tr-title" className="font-semibold">
              {t("selectionTitle")}
            </h2>
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              aria-label={t("close")}
              className="hover:bg-surface-2 -mr-2 rounded-[3px] p-1.5"
            >
              <CloseIcon className="size-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-4 pt-3 text-sm">
            <span className="text-muted">{t("to")}</span>
            <div
              role="group"
              aria-label={t("to")}
              className="border-border-strong flex overflow-hidden rounded-[4px] border"
            >
              {LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={open.to === l}
                  onClick={() => open.to !== l && run(open.text, l)}
                  className={cn(
                    "px-2.5 py-1",
                    open.to === l
                      ? "bg-primary text-primary-fg"
                      : "hover:bg-surface-2",
                  )}
                >
                  {tl(l)}
                </button>
              ))}
            </div>
          </div>
          <div
            className="overflow-y-auto px-4 py-3"
            aria-live="polite"
            aria-busy={state === "busy"}
          >
            <p
              lang={textLang(open.text)}
              className="text-muted line-clamp-3 border-l-2 pl-3 text-sm"
            >
              {open.text}
            </p>
            {state === "busy" && !out && (
              <p role="status" className="text-muted mt-3 text-sm">
                {t("working1")}
              </p>
            )}
            {out && (
              <p
                lang={open.to}
                className="prose-law mt-3 leading-relaxed whitespace-pre-line"
              >
                {out}
              </p>
            )}
            {warn && (
              <p className="bg-warn-soft mt-2 rounded-[3px] px-2 py-1 text-xs">
                {t("numbersWarn1")}
              </p>
            )}
            {error && (
              <p role="alert" className="text-danger mt-3 text-sm">
                {error}
              </p>
            )}
          </div>
          {state === "done" && (
            <p className="border-border text-muted border-t px-4 py-2 text-xs">
              {t("note")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
