"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { Lang } from "@/lib/data/types";
import { cn } from "../ui/cn";
import { defaultTarget, streamTranslate, textLang } from "./stream";

const MAX = 20_000;
const LANGS: Lang[] = ["hy", "ru", "en"];

interface Piece {
  text: string;
  checked: boolean;
}

/** Translation of the user's own document (a contract, a letter): text in, translation out. */
export default function TranslateForm() {
  const t = useTranslations("Translate");
  const tl = useTranslations("Lang");
  const locale = useLocale() as Lang;
  const [text, setText] = useState("");
  const [to, setTo] = useState<Lang | null>(null);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [progress, setProgress] = useState<{ i: number; n: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [terms, setTerms] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const target = to ?? defaultTarget(textLang(text || "ա"), locale);
  const busy = progress !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setPieces([]);
    setError(null);
    setTerms(null);
    setProgress({ i: 0, n: 1 });
    try {
      await streamTranslate(text, target, c.signal, (ev) => {
        if (ev.t === "chunk") {
          setPieces((p) => [...p, { text: ev.text, checked: ev.checked }]);
          setProgress({ i: ev.i + 1, n: ev.n });
        } else if (ev.t === "done") setTerms(ev.terms);
        else if (ev.t === "error")
          setError(
            ev.code === "rate_limited"
              ? t("errorRate")
              : ev.code === "not_configured"
                ? t("errorNotConfigured")
                : t("errorFailed"),
          );
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError(t("errorFailed"));
    } finally {
      setProgress(null);
    }
  }

  const result = pieces.map((p) => p.text).join("\n");

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="tr-text" className="font-semibold">
          {t("source")}
        </label>
        <textarea
          id="tr-text"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX))}
          rows={10}
          aria-describedby="tr-limit tr-privacy"
          className="border-border-strong bg-surface focus-visible:border-primary w-full rounded-[4px] border p-3 text-[15px] leading-relaxed"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="tr-limit" className="text-muted num text-sm">
            {t("limit", { count: text.length, max: MAX })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">{t("to")}</span>
            <div
              role="group"
              aria-label={t("to")}
              className="border-border-strong flex overflow-hidden rounded-[4px] border"
            >
              {LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={target === l}
                  onClick={() => setTo(l)}
                  className={cn(
                    "px-3 py-1.5 text-sm",
                    target === l
                      ? "bg-primary text-primary-fg"
                      : "hover:bg-surface-2",
                  )}
                >
                  {tl(l)}
                </button>
              ))}
            </div>
            {text && (
              <button
                type="button"
                onClick={() => {
                  ctrl.current?.abort();
                  setText("");
                  setPieces([]);
                  setError(null);
                }}
                className="border-border-strong hover:bg-surface-2 rounded-[4px] border px-3 py-1.5 text-sm"
              >
                {t("clear")}
              </button>
            )}
            <button
              type="submit"
              disabled={!text.trim() || busy}
              className="bg-primary text-primary-fg rounded-[4px] px-4 py-1.5 text-sm font-semibold disabled:opacity-50"
            >
              {t("submit")}
            </button>
          </div>
        </div>
        <p id="tr-privacy" className="text-muted text-xs">
          {t("privacy")}
        </p>
      </form>

      {(busy || pieces.length > 0 || error) && (
        <section
          aria-labelledby="tr-result"
          aria-busy={busy}
          className="flex flex-col gap-3"
        >
          <div className="border-fg flex flex-wrap items-baseline justify-between gap-3 border-b-2 pb-1">
            <h2 id="tr-result" className="display text-xl">
              {t("result")}
            </h2>
            {pieces.length > 0 && !busy && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(result);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
                className="text-primary text-sm font-medium hover:underline"
              >
                {copied ? t("copied") : t("copy")}
              </button>
            )}
          </div>
          {busy && (
            <p role="status" className="text-muted text-sm">
              {progress && progress.n > 1
                ? t("working", {
                    i:
                      progress.i + 1 > progress.n ? progress.n : progress.i + 1,
                    n: progress.n,
                  })
                : t("working1")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <div
            lang={target}
            className="prose-law flex flex-col gap-3 leading-relaxed whitespace-pre-line"
          >
            {pieces.map((p, i) => (
              <div key={i}>
                {!p.checked && (
                  <p className="bg-warn-soft text-fg mb-1 rounded-[3px] px-2 py-1 font-sans text-xs">
                    {t("numbersWarn", { i: i + 1 })}
                  </p>
                )}
                <p>{p.text}</p>
              </div>
            ))}
          </div>
          {pieces.length > 0 && !busy && (
            <p className="text-muted text-xs">
              {t("note")}
              {terms !== null && terms > 0 && ` ${t("terms", { n: terms })}`}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
