"use client";

import { addressShort } from "@/lib/cite";
import { record } from "@/lib/client/journal";
import { Link } from "@/i18n/navigation";
import VoiceButton from "../VoiceButton";
import { useLocale, useTranslations } from "next-intl";
import { longDate } from "@/components/format";
import { useEffect, useRef, useState } from "react";
import type { AskAnswer, AskEvent } from "@/lib/ai/schema";
import Button from "../ui/Button";
import { cn } from "../ui/cn";
import RfAfterAnswer from "./RfAfterAnswer";

type Step = Extract<AskEvent, { t: "status" }>["step"];
type ErrorCode = Extract<AskEvent, { t: "error" }>["code"];

interface Run {
  question: string;
  step: Step | null;
  n?: number;
  draft: { short: string; explanation: string } | null;
  answer: AskAnswer | null;
  error: ErrorCode | null;
  /** The model asked one clarifying question before answering. */
  clarify?: string;
  /** «Сравнить с РФ»: compare the cited articles with Russian law after the answer. */
  rf?: boolean;
}

type Mode = "general" | "practice" | "tax" | "rf" | "check";
const MODES: Mode[] = ["general", "practice", "tax", "rf", "check"];

const HISTORY_KEY = "ask:history:v1";
const HISTORY_MAX = 30;

function readHistory(): AskAnswer[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as AskAnswer[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeHistory(list: AskAnswer[]) {
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(list.slice(0, HISTORY_MAX)),
    );
  } catch {
    // Private mode or a full storage: history is a convenience, the answer is still shown.
  }
}

const STEP_KEY = {
  rewrite: "stepRewrite",
  search: "stepSearch",
  answer: "stepAnswer",
  verify: "stepVerify",
  retry: "stepRetry",
  recheck: "stepRecheck",
} as const;

const ERROR_KEY = {
  not_configured: "errorNotConfigured",
  rate_limited: "errorRateLimited",
  bad_request: "errorBadRequest",
  failed: "errorFailed",
  refused: "errorRefused",
} as const;

/** Explanation text with [n] markers turned into links to the norms below. */
function WithMarkers({
  text,
  prefix,
  live,
}: {
  text: string;
  prefix: string;
  live?: boolean;
}) {
  const t = useTranslations("Ask");
  const parts = text.split(/(\[P?\d+\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const pm = p.match(/^\[P(\d+)\]$/);
        if (pm)
          return live ? (
            <sup key={i} className="text-muted">
              {p}
            </sup>
          ) : (
            <sup key={i}>
              <a
                href={`#${prefix}-practice-${pm[1]}`}
                aria-label={t("practiceRef", { n: pm[1] })}
                className="text-accent num px-px font-sans font-semibold hover:underline"
              >
                P{pm[1]}
              </a>
            </sup>
          );
        const m = p.match(/^\[(\d+)\]$/);
        if (!m) return <span key={i}>{p}</span>;
        if (live)
          return (
            <sup key={i} className="text-muted">
              {p}
            </sup>
          );
        return (
          <sup key={i}>
            <a
              href={`#${prefix}-cite-${m[1]}`}
              aria-label={t("citation", { n: m[1] })}
              className="text-primary num px-px font-sans font-semibold hover:underline"
            >
              {m[1]}
            </a>
          </sup>
        );
      })}
    </>
  );
}

function Paragraphs({
  text,
  prefix,
  live,
}: {
  text: string;
  prefix: string;
  live?: boolean;
}) {
  return (
    <>
      {text
        .split(/\n{2,}|\n/)
        .filter((x) => x.trim())
        .map((x, i) => (
          <p key={i}>
            <WithMarkers text={x} prefix={prefix} live={live} />
          </p>
        ))}
    </>
  );
}

function Feedback({ answer }: { answer: AskAnswer }) {
  const t = useTranslations("Ask");
  const locale = useLocale();
  const [verdict, setVerdict] = useState<"useful" | "inaccurate" | null>(null);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);

  async function send(v: "useful" | "inaccurate", text = "") {
    setVerdict(v);
    if (v === "inaccurate" && !text) return; // ask what is wrong first
    try {
      await fetch("/api/ask/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          answerId: answer.id,
          verdict: v,
          comment: text,
          question: answer.question,
          citations: answer.citations.map((c) => c.address),
          locale,
        }),
      });
      setSent(true);
    } catch {
      setSent(false);
    }
  }

  if (sent) return <p className="text-muted text-sm">{t("thanks")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={verdict === "useful" ? "primary" : "secondary"}
          onClick={() => send("useful")}
        >
          {t("useful")}
        </Button>
        <Button
          size="sm"
          variant={verdict === "inaccurate" ? "primary" : "secondary"}
          onClick={() => setVerdict("inaccurate")}
        >
          {t("inaccurate")}
        </Button>
      </div>
      {verdict === "inaccurate" && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send("inaccurate", comment.trim() || "—");
          }}
        >
          <label htmlFor={`fb-${answer.id}`} className="text-sm font-medium">
            {t("commentLabel")}
          </label>
          <textarea
            id={`fb-${answer.id}`}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("commentPlaceholder")}
            className="border-border-strong bg-surface focus-visible:border-primary rounded-[4px] border px-2.5 py-2 text-sm"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="self-start"
          >
            {t("sendFeedback")}
          </Button>
        </form>
      )}
    </div>
  );
}

function AnswerView({ answer }: { answer: AskAnswer }) {
  const t = useTranslations("Ask");
  const locale = useLocale();
  const prefix = `a${answer.id.slice(0, 8)}`;
  const date = longDate(locale, answer.asOf);

  if (answer.status === "not_found")
    return (
      <div className="flex flex-col gap-4">
        <p className="border-warn border-l-4 pl-3">{t("notFound")}</p>
        <p className="text-muted text-xs">{t("footer", { date })}</p>
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      {answer.langMismatch && (
        <p
          role="note"
          className="bg-warn-soft text-warn rounded-[3px] px-3 py-2 text-sm"
        >
          {t("langMismatch")}
        </p>
      )}
      <p className="text-[17px] leading-relaxed font-semibold">
        <WithMarkers text={answer.short} prefix={prefix} />
      </p>
      {answer.explanation && (
        <div className="flex flex-col gap-3 leading-relaxed">
          <Paragraphs text={answer.explanation} prefix={prefix} />
        </div>
      )}
      {answer.caveats.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="font-sans text-sm font-semibold">{t("caveats")}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {answer.caveats.map((c, i) => (
              <li key={i}>
                <WithMarkers text={c} prefix={prefix} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {answer.missing.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="font-sans text-sm font-semibold">{t("missing")}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {answer.missing.map((c, i) => (
              <li key={i}>
                <WithMarkers text={c} prefix={prefix} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby={`${prefix}-norms`} className="flex flex-col">
        <h3
          id={`${prefix}-norms`}
          className="border-fg border-b-2 pb-1.5 font-sans text-sm font-semibold"
        >
          {t("norms")}
        </h3>
        <ol className="flex flex-col">
          {answer.citations.map((c) => (
            <li
              key={c.n}
              id={`${prefix}-cite-${c.n}`}
              className="border-border grid scroll-mt-24 grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-b py-3"
            >
              <span className="text-primary num pt-0.5 font-sans font-semibold">
                {c.n}
              </span>
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="font-sans text-sm font-medium">
                    {c.label}
                  </span>
                  <a
                    href={c.href}
                    className="text-primary shrink-0 font-sans text-sm font-medium hover:underline"
                  >
                    {t("open")}
                  </a>
                </div>
                <blockquote
                  lang={c.quoteLang}
                  className="border-primary border-l-2 pl-3 text-[15px] leading-relaxed"
                >
                  «{c.quote}»
                  <span className="text-muted mt-0.5 block font-sans text-xs">
                    {t("inOriginal")} ·{" "}
                    <span className="num" title={c.address}>
                      {addressShort(c.address, locale as "hy" | "ru" | "en")}
                    </span>
                  </span>
                </blockquote>
                {c.translation && (
                  <details className="text-sm">
                    <summary className="text-muted cursor-pointer font-sans text-xs">
                      {t("translation")} (
                      {c.translation.official === true
                        ? t("translationOfficial")
                        : c.translation.official === false
                          ? t("translationUnofficial")
                          : t("translationUnknown")}
                      {c.translation.outdated
                        ? `; ${t("translationOutdated")}`
                        : ""}
                      )
                    </summary>
                    <p
                      lang={c.translation.lang}
                      className="mt-1.5 whitespace-pre-line"
                    >
                      {c.translation.text}
                    </p>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ol>
        {answer.rejected > 0 && (
          <p className="text-muted mt-2 text-xs">
            {t("rejected", { count: answer.rejected })}
          </p>
        )}
      </section>

      {answer.practice && answer.practice.length > 0 && (
        <section
          aria-labelledby={`${prefix}-practice`}
          className="flex flex-col"
        >
          <div className="border-fg flex flex-wrap items-baseline justify-between gap-2 border-b-2 pb-1.5">
            <h3
              id={`${prefix}-practice`}
              className="font-sans text-sm font-semibold"
            >
              {t("practice")}
            </h3>
            <span className="bg-warn-soft text-warn rounded-[3px] px-1.5 font-sans text-xs leading-5 font-medium">
              {t("practiceBadge")}
            </span>
          </div>
          <ol className="flex flex-col">
            {answer.practice.map((p) => (
              <li
                key={p.pid}
                id={`${prefix}-practice-${p.pid.slice(1)}`}
                className="border-border grid scroll-mt-24 grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-b py-3"
              >
                <span className="text-accent num pt-0.5 font-sans text-sm font-semibold">
                  {p.pid}
                </span>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-sans text-sm">
                    <span className="num text-muted">
                      {t("practiceCourt", {
                        date: p.date ?? "",
                        number: p.caseNumber ?? "",
                      })}
                      {!p.cited && ` · ${t("practiceAttached")}`}
                    </span>
                    <a
                      href={p.href}
                      className="text-primary shrink-0 font-medium hover:underline"
                    >
                      {t("open")}
                    </a>
                  </div>
                  <p lang={p.textLang} className="text-[15px] leading-relaxed">
                    {p.text}
                  </p>
                  <blockquote
                    lang="hy"
                    className="border-primary border-l-2 pl-3 text-sm leading-relaxed"
                  >
                    «{p.quote}»
                  </blockquote>
                </div>
              </li>
            ))}
          </ol>
          <p className="text-muted mt-2 text-xs">{t("practiceNote")}</p>
        </section>
      )}

      <Feedback answer={answer} />
      {answer.footnotesChecked !== undefined && (
        <p className="text-muted text-xs">
          {answer.footnotesChecked
            ? t("footnotesChecked")
            : t("footnotesQuoteOnly")}
        </p>
      )}
      <p className="text-muted text-xs">{t("footer", { date })}</p>
    </div>
  );
}

/**
 * The AI lawyer: a question box, the answer streaming in as a draft, then the checked answer
 * with its norms. On the /ask page and, scoped to one act, in the document card.
 */
export default function AskChat({
  examples = [],
  actId,
  compact,
  seed,
}: {
  examples?: string[];
  /** Limit the answer to this act's articles. */
  actId?: number;
  compact?: boolean;
  /** A question about one norm, put in the box (not sent): "Ask AI about this fragment". */
  seed?: { question: string; focus: string; key: number };
}) {
  const t = useTranslations("Ask");
  const locale = useLocale();
  const [q, setQ] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<AskAnswer[]>([]);
  const ctrl = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const submitRef = useRef<((question: string) => Promise<void>) | null>(null);
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<Mode>("general");
  const [reply, setReply] = useState("");
  const busy = !!run && !run.answer && !run.error && !run.clarify;

  // History lives in localStorage, which the server cannot read: load it after mounting.
  // A question passed in the address (/ask?q=…, from the search page) is asked at once.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setHistory(readHistory());
      const passed = actId
        ? null
        : new URLSearchParams(window.location.search).get("q");
      if (passed && passed.trim().length >= 3) {
        setQ(passed);
        void submitRef.current?.(passed);
      }
    });
    return () => {
      cancelAnimationFrame(id);
      ctrl.current?.abort();
    };
  }, [actId]);

  useEffect(() => {
    submitRef.current = submit;
  });

  useEffect(() => {
    if (!seed) return;
    const id = requestAnimationFrame(() => {
      setQ(seed.question);
      setFocus(seed.focus);
      input.current?.focus();
      input.current?.setSelectionRange(
        seed.question.length,
        seed.question.length,
      );
    });
    return () => cancelAnimationFrame(id);
  }, [seed]);

  async function submit(question: string, opts: { clarify?: boolean } = {}) {
    const text = question.trim();
    if (text.length < 3 || busy) return;
    record({ kind: "ask", q: text });
    setReply("");
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setRun({
      question: text,
      rf: mode === "rf",
      step: null,
      draft: null,
      answer: null,
      error: null,
    });
    const patch = (p: Partial<Run>) => setRun((r) => (r ? { ...r, ...p } : r));
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question: text,
          locale,
          actId,
          focus,
          mode: mode === "tax" || mode === "practice" ? mode : "general",
          clarify: opts.clarify ?? true,
        }),
        signal: c.signal,
      });
      const ndjson = res.headers.get("content-type")?.includes("ndjson");
      if (!res.ok || !res.body || !ndjson) {
        const e = (await res.json().catch(() => null)) as AskEvent | null;
        patch({ error: e?.t === "error" ? e.code : "failed" });
        return;
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as AskEvent;
          if (e.t === "status")
            patch({
              step: e.step,
              n: e.n,
              ...(e.step === "retry" || e.step === "recheck"
                ? { draft: null }
                : {}),
            });
          else if (e.t === "draft")
            patch({ draft: { short: e.short, explanation: e.explanation } });
          else if (e.t === "clarify") {
            finished = true;
            patch({ clarify: e.question });
          } else if (e.t === "error") {
            finished = true;
            patch({ error: e.code });
          } else if (e.t === "done") {
            finished = true;
            patch({ answer: e.answer, draft: null });
            if (!actId) {
              const next = [
                e.answer,
                ...readHistory().filter((h) => h.id !== e.answer.id),
              ];
              writeHistory(next);
              setHistory(next.slice(0, HISTORY_MAX));
            }
          }
        }
      }
      if (!finished) patch({ error: "failed" });
    } catch (err) {
      if ((err as Error).name !== "AbortError") patch({ error: "failed" });
    }
  }

  return (
    <div className={cn("flex flex-col", compact ? "gap-4" : "gap-6")}>
      {!actId && (
        <div
          role="radiogroup"
          aria-label={t("modeLabel")}
          data-print-hide
          className="flex flex-wrap gap-1.5"
        >
          {MODES.map((m) =>
            m === "check" ? (
              <Link
                key={m}
                href="/check"
                className="border-border hover:border-fg rounded-[3px] border px-3 py-1.5 text-sm"
              >
                {t("mode_check")}
              </Link>
            ) : (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-[3px] border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50",
                  mode === m
                    ? "border-primary bg-primary text-primary-fg font-semibold"
                    : "border-border hover:border-fg",
                )}
              >
                {t(`mode_${m}`)}
              </button>
            ),
          )}
        </div>
      )}
      <form
        data-print-hide
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(q);
        }}
      >
        <label
          htmlFor={actId ? "ask-act-input" : "ask-input"}
          className="sr-only"
        >
          {actId ? t("askAboutAct") : t("title")}
        </label>
        <div className="border-border-strong bg-surface focus-within:border-primary flex items-end gap-2 rounded-[4px] border-2 p-2">
          <textarea
            id={actId ? "ask-act-input" : "ask-input"}
            ref={input}
            rows={compact ? 2 : 3}
            value={q}
            maxLength={2000}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit(q);
              }
            }}
            placeholder={t("placeholder")}
            className="placeholder:text-muted min-h-16 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none"
          />
          <VoiceButton onText={setQ} />
          <Button type="submit" disabled={busy || q.trim().length < 3}>
            {busy ? t("sending") : t("send")}
          </Button>
        </div>
        {!compact && <p className="text-muted text-xs">{t("hints")}</p>}
      </form>

      {!run && examples.length > 0 && (
        <section
          data-print-hide
          className="border-fg flex flex-col gap-2 border-t-2 pt-4"
        >
          <h2 className="font-semibold">{t("examplesTitle")}</h2>
          <ul className="border-border flex flex-col border-t">
            {examples.map((x) => (
              <li key={x} className="border-border border-b">
                <button
                  type="button"
                  onClick={() => {
                    setQ(x);
                    void submit(x);
                  }}
                  className="hover:text-primary w-full py-2.5 text-left"
                >
                  {x}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {run && (
        <article
          aria-live="polite"
          aria-busy={busy}
          className="flex flex-col gap-4"
        >
          <h2 className="border-fg border-t-2 pt-4 font-sans text-base font-semibold">
            {run.question}
          </h2>
          {busy && run.step && (
            <p className="text-muted flex items-center gap-2 font-sans text-sm">
              <span
                aria-hidden
                className="bg-primary size-1.5 animate-pulse rounded-full"
              />
              {t(STEP_KEY[run.step], { n: run.n ?? 0 })}
            </p>
          )}
          {busy && run.draft && (run.draft.short || run.draft.explanation) && (
            <div className="text-fg/80 flex flex-col gap-3 leading-relaxed">
              <p className="text-warn font-sans text-xs font-medium">
                {t("checking")}
              </p>
              {run.draft.short && (
                <p className="font-semibold">
                  <WithMarkers text={run.draft.short} prefix="draft" live />
                </p>
              )}
              <Paragraphs text={run.draft.explanation} prefix="draft" live />
            </div>
          )}
          {run.clarify && (
            <form
              data-print-hide
              className="border-primary bg-surface-2 flex flex-col gap-2 border-l-4 px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (reply.trim())
                  void submit(
                    `${run.question}\n${run.clarify}\n${reply.trim()}`,
                    {
                      clarify: false,
                    },
                  );
              }}
            >
              <p className="text-muted text-xs">{t("clarifyLead")}</p>
              <label htmlFor="ask-reply" className="font-medium">
                {run.clarify}
              </label>
              <textarea
                id="ask-reply"
                rows={2}
                maxLength={500}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                className="border-border focus:border-primary bg-surface rounded-[3px] border px-2 py-1.5 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={!reply.trim()}>
                  {t("clarifySend")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void submit(run.question, { clarify: false })}
                >
                  {t("clarifySkip")}
                </Button>
              </div>
            </form>
          )}
          {run.error && (
            <p
              role="alert"
              className="border-danger text-danger border-l-4 pl-3"
            >
              {t(ERROR_KEY[run.error])}
            </p>
          )}
          {run.answer && <AnswerView answer={run.answer} />}
          {run.answer && run.rf && run.answer.citations.length > 0 && (
            <RfAfterAnswer citations={run.answer.citations} />
          )}
          {run.answer && (
            <button
              type="button"
              data-print-hide
              onClick={() => window.print()}
              className="text-primary self-start text-sm font-medium hover:underline"
            >
              {t("savePdf")}
            </button>
          )}
        </article>
      )}

      {!actId && history.length > 0 && (
        <section data-print-hide className="flex flex-col gap-2">
          <div className="border-border flex items-baseline justify-between gap-3 border-b pb-1.5">
            <h2 className="font-sans text-sm font-semibold">{t("history")}</h2>
            <button
              type="button"
              onClick={() => {
                writeHistory([]);
                setHistory([]);
              }}
              className="text-muted hover:text-fg text-xs underline-offset-2 hover:underline"
            >
              {t("clearHistory")}
            </button>
          </div>
          <p className="text-muted text-xs">{t("historyNote")}</p>
          <ul className="flex flex-col">
            {history.map((h) => (
              <li key={h.id} className="border-border border-b">
                <button
                  type="button"
                  onClick={() => {
                    ctrl.current?.abort();
                    setRun({
                      question: h.question,
                      step: null,
                      draft: null,
                      answer: h,
                      error: null,
                    });
                    window.scrollTo({ top: 0 });
                  }}
                  className="hover:text-primary w-full py-2 text-left text-sm"
                >
                  {h.question}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
