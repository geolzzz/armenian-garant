"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { longDate } from "@/components/format";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { Field, Input } from "@/components/ui/Field";
import {
  STATUS_ORDER,
  type CheckRef,
  type CheckReport,
  type RefStatus,
} from "@/lib/check/types";
import RefCard, { type MeaningHint } from "./RefCard";
import { STATUS_DOT, STATUS_MARK } from "./status";

const SAVED_KEY = "ag-check-saved";
const MAX_SAVED = 20;

interface Saved {
  id: string;
  title: string;
  text: string;
  date: string | null;
  checkedAt: string;
  counts: Record<RefStatus, number>;
}

const AREA =
  "w-full rounded-[4px] border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

function readSaved(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as Saved[];
  } catch {
    return [];
  }
}

const problem = (r: CheckRef) => r.status !== "ok";

/**
 * The document check (step 13): upload or paste, then the document with every reference
 * highlighted by status, the details of the chosen one, the problems by severity, exports, the
 * optional AI check of meaning and the list of saved documents for a re-check.
 */
export default function CheckTool() {
  const t = useTranslations("Check");
  const format = useFormatter();
  const locale = useLocale();
  const [tab, setTab] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<CheckReport | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [meaning, setMeaning] = useState<Record<number, MeaningHint>>({});
  const [meaningState, setMeaningState] = useState<"idle" | "confirm" | "busy" | "done" | "error" | "off">("idle");
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [savedNow, setSavedNow] = useState(false);
  const docRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    setSaved(readSaved());
  }, []);

  const fmt = (d: string) => longDate(format, d);

  async function run(input?: { text: string; date: string | null }) {
    setBusy(true);
    setError(null);
    setMeaning({});
    setMeaningState("idle");
    setSavedNow(false);
    const form = new FormData();
    if (input) {
      form.set("text", input.text);
      if (input.date) form.set("date", input.date);
    } else {
      if (tab === "file" && file) form.set("file", file);
      else form.set("text", text);
      if (date) form.set("date", date);
    }
    try {
      const res = await fetch("/api/check", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        const code = data?.error as string | undefined;
        setError(t.has(`error_${code}` as never) ? t(`error_${code}` as never) : t("error_failed"));
        return;
      }
      const rep = data as CheckReport;
      setReport(rep);
      if (input) setDate(input.date ?? "");
      const first = [...rep.refs].sort(
        (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
      )[0];
      setSelected(first?.id ?? null);
      requestAnimationFrame(() => resultsRef.current?.focus());
    } catch {
      setError(t("error_failed"));
    } finally {
      setBusy(false);
    }
  }

  const problems = useMemo(
    () =>
      (report?.refs ?? [])
        .filter(problem)
        .sort(
          (a, b) =>
            STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
            a.para - b.para ||
            a.start - b.start,
        ),
    [report],
  );
  const current = report?.refs.find((r) => r.id === selected) ?? null;

  function pick(id: number) {
    setSelected(id);
    docRef.current
      ?.querySelector(`[data-ref="${id}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function save() {
    if (!report) return;
    const body = report.paragraphs.join("\n");
    const entry: Saved = {
      id: `${Date.now()}`,
      title: report.paragraphs.find((p) => p.length > 3)?.slice(0, 90) ?? "—",
      text: body.slice(0, 400_000),
      date: report.docDateFromText ? null : report.docDate,
      checkedAt: new Date().toISOString(),
      counts: report.counts,
    };
    const list = [entry, ...readSaved().filter((s) => s.text !== entry.text)].slice(0, MAX_SAVED);
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    setSaved(list);
    setSavedNow(true);
  }

  function remove(id: string) {
    const list = readSaved().filter((s) => s.id !== id);
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    setSaved(list);
  }

  async function recheck(s: Saved) {
    await run({ text: s.text, date: s.date });
    const list = readSaved().map((x) =>
      x.id === s.id ? { ...x, checkedAt: new Date().toISOString() } : x,
    );
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    setSaved(list);
  }

  async function checkMeaning() {
    if (!report) return;
    setMeaningState("busy");
    const items = report.refs
      .filter((r) => r.address && (r.status === "ok" || r.status === "pending" || r.status === "changed"))
      .slice(0, 40)
      .map((r) => {
        const p = report.paragraphs[r.para];
        return {
          id: r.id,
          address: r.address,
          fragment: p.slice(Math.max(0, r.start - 300), r.end + 300),
        };
      });
    try {
      const res = await fetch("/api/check/meaning", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items, locale }),
      });
      if (res.status === 503) return setMeaningState("off");
      const data = (await res.json()) as { items?: (MeaningHint & { id: number })[] };
      if (!res.ok || !data.items) throw new Error();
      setMeaning(Object.fromEntries(data.items.map((x) => [x.id, x])));
      setMeaningState("done");
    } catch {
      setMeaningState("error");
    }
  }

  async function exportAs(kind: "pdf" | "docx") {
    if (!report) return;
    setExporting(kind);
    try {
      const res = await fetch(`/api/check/export?format=${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ report, meaning, locale }),
      });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `check-report.${kind}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setError(t("error_failed"));
    } finally {
      setExporting(null);
    }
  }

  const maybeCount = Object.values(meaning).filter((m) => m.verdict === "maybe_not").length;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <div role="tablist" aria-label={t("file")} className="border-border flex gap-1 border-b">
          {(["file", "text"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                tab === k ? "border-primary text-fg" : "text-muted hover:text-fg border-transparent",
              )}
            >
              {k === "file" ? t("tabFile") : t("tabText")}
            </button>
          ))}
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          {tab === "file" ? (
            <Field label={t("file")} htmlFor="ck-file">
              <input
                id="ck-file"
                type="file"
                accept=".docx,.pdf,.txt,.png,.jpg,.jpeg,.tif,.tiff,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                aria-describedby="ck-file-hint"
                className="file:border-border-strong file:bg-surface file:text-fg hover:file:bg-surface-2 text-sm file:mr-3 file:rounded-[4px] file:border file:px-3 file:py-2 file:text-sm"
              />
              <p id="ck-file-hint" className="text-muted text-xs">
                {t("fileHint")}
              </p>
            </Field>
          ) : (
            <Field label={t("text")} htmlFor="ck-text">
              <textarea
                id="ck-text"
                rows={10}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("textPlaceholder")}
                className={AREA}
              />
            </Field>
          )}
          <div className="flex flex-wrap items-end gap-4">
            <Field label={t("date")} htmlFor="ck-date" className="w-48">
              <Input id="ck-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-describedby="ck-date-hint" />
            </Field>
            <Button
              type="submit"
              disabled={busy || (tab === "file" ? !file : !text.trim())}
            >
              {busy ? t("running") : t("run")}
            </Button>
          </div>
          <p id="ck-date-hint" className="text-muted text-xs">
            {t("dateHint")} {t("privacy")}
          </p>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
        </form>
      </section>

      {report && (
        <section
          ref={resultsRef}
          tabIndex={-1}
          aria-labelledby="ck-summary"
          className="flex flex-col gap-6 outline-none"
        >
          <header className="border-fg flex flex-col gap-3 border-t-2 pt-4">
            <h2 id="ck-summary" className="display text-[24px]">
              {t("found", { n: report.refs.length })}
            </h2>
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {STATUS_ORDER.filter((s) => report.counts[s] > 0).map((s) => (
                <li key={s} className="flex items-center gap-1.5">
                  <span aria-hidden className={`inline-block size-2.5 rounded-full ${STATUS_DOT[s]}`} />
                  {t(`status_${s}`)}: <span className="num font-semibold">{report.counts[s]}</span>
                </li>
              ))}
            </ul>
            <p className="text-muted text-sm">
              {report.docDate
                ? `${t("docDate", { date: fmt(report.docDate) })} (${report.docDateFromText ? t("docDateFromText") : t("docDateGiven")}). `
                : ""}
              {t("took", { chars: report.chars, ms: report.ms })}
            </p>
            {!report.docDate && (
              <p className="bg-warn-soft text-warn rounded-[3px] px-3 py-2 text-sm">{t("noDate")}</p>
            )}
            {(report.source === "ocr" || report.source === "image") && (
              <p className="bg-warn-soft text-warn rounded-[3px] px-3 py-2 text-sm">{t(`source_${report.source}`)}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" disabled={!!exporting} onClick={() => exportAs("pdf")}>
                {exporting === "pdf" ? t("exporting") : t("pdf")}
              </Button>
              <Button variant="secondary" size="sm" disabled={!!exporting} onClick={() => exportAs("docx")}>
                {exporting === "docx" ? t("exporting") : t("docx")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={meaningState === "busy"}
                onClick={() => setMeaningState("confirm")}
              >
                {meaningState === "busy" ? t("meaningRunning") : t("meaning")}
              </Button>
              <Button variant="ghost" size="sm" onClick={save}>
                {t("save")}
              </Button>
            </div>
            {meaningState === "confirm" && (
              <div role="alertdialog" aria-labelledby="ck-mw" className="bg-surface-2 flex flex-col gap-2 rounded-[4px] p-3 text-sm">
                <p id="ck-mw">{t("meaningWarn")}</p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={checkMeaning}>
                    {t("continue")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setMeaningState("idle")}>
                    {t("cancel")}
                  </Button>
                </div>
              </div>
            )}
            <p role="status" className="text-sm">
              {meaningState === "done" && t("meaningDone", { n: Object.keys(meaning).length, maybe: maybeCount })}
              {meaningState === "error" && <span className="text-danger">{t("meaningFailed")}</span>}
              {meaningState === "off" && <span className="text-muted">{t("meaningOff")}</span>}
              {savedNow && <span className="text-ok"> {t("saved")}</span>}
            </p>
          </header>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="border-fg border-b-2 pb-2 font-semibold">{t("document")}</h3>
              <p className="text-muted text-xs">{t("selectHint")}</p>
              <div ref={docRef} className="flex max-w-[72ch] flex-col gap-3 font-serif leading-relaxed">
                {report.paragraphs.map((p, i) => (
                  <Paragraph
                    key={i}
                    text={p}
                    lang={report.langs[i]}
                    refs={report.refs.filter((r) => r.para === i)}
                    selected={selected}
                    meaning={meaning}
                    onPick={setSelected}
                    label={(r) => `${r.text}: ${t(`one_${r.status}`)}`}
                  />
                ))}
              </div>
            </div>

            <aside className="flex flex-col gap-6 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
              {current && (
                <section className="border-fg border-t-2 pt-3">
                  <RefCard r={current} meaning={meaning[current.id]} />
                </section>
              )}
              <section className="flex flex-col gap-2">
                <h3 className="border-fg border-b-2 pb-2 font-semibold">{t("problems")}</h3>
                {problems.length === 0 ? (
                  <p className="text-muted text-sm">{t("noProblems")}</p>
                ) : (
                  <ol className="flex flex-col">
                    {problems.map((r) => (
                      <li key={r.id} className="border-border border-b">
                        <button
                          type="button"
                          onClick={() => pick(r.id)}
                          aria-current={r.id === selected ? "true" : undefined}
                          className={cn(
                            "hover:bg-surface-2 flex w-full items-start gap-2 px-1 py-2 text-left text-sm",
                            r.id === selected && "bg-surface-2",
                          )}
                        >
                          <span aria-hidden className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${STATUS_DOT[r.status]}`} />
                          <span className="flex flex-col">
                            <span className="font-medium">{r.text}</span>
                            <span className="text-muted">{t(`one_${r.status}`)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </aside>
          </div>
        </section>
      )}

      {saved.length > 0 && (
        <section aria-labelledby="ck-saved" className="flex flex-col gap-2">
          <h2 id="ck-saved" className="border-fg border-b-2 pb-2 font-semibold">
            {t("savedList")}
          </h2>
          <p className="text-muted text-xs">{t("savedNote")}</p>
          <ul className="flex flex-col">
            {saved.map((s) => (
              <li key={s.id} className="border-border flex flex-wrap items-center gap-x-4 gap-y-1 border-b py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span className="text-muted">{t("lastChecked", { date: fmt(s.checkedAt) })}</span>
                <span className="flex gap-2">
                  {STATUS_ORDER.filter((k) => k !== "ok" && s.counts[k] > 0).map((k) => (
                    <span key={k} className="flex items-center gap-1" title={t(`status_${k}`)}>
                      <span aria-hidden className={`inline-block size-2 rounded-full ${STATUS_DOT[k]}`} />
                      <span className="num">{s.counts[k]}</span>
                      <span className="sr-only">{t(`status_${k}`)}</span>
                    </span>
                  ))}
                </span>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => recheck(s)}>
                  {t("recheck")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(s.id)}>
                  {t("remove")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Paragraph({
  text,
  lang,
  refs,
  selected,
  meaning,
  onPick,
  label,
}: {
  text: string;
  lang: string;
  refs: CheckRef[];
  selected: number | null;
  meaning: Record<number, MeaningHint>;
  onPick: (id: number) => void;
  label: (r: CheckRef) => string;
}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const r of [...refs].sort((a, b) => a.start - b.start)) {
    if (r.start < at) continue;
    if (r.start > at) parts.push(<Fragment key={`t${at}`}>{text.slice(at, r.start)}</Fragment>);
    const maybe = meaning[r.id]?.verdict === "maybe_not";
    parts.push(
      <button
        key={r.id}
        type="button"
        data-ref={r.id}
        onClick={() => onPick(r.id)}
        aria-pressed={selected === r.id}
        aria-label={label(r)}
        className={cn(
          "rounded-[2px] px-0.5 underline decoration-2 underline-offset-4",
          STATUS_MARK[r.status],
          selected === r.id && "ring-fg ring-2 ring-offset-1",
          maybe && "outline-warn outline-2 outline-dashed",
        )}
      >
        {text.slice(r.start, r.end)}
      </button>,
    );
    at = r.end;
  }
  if (at < text.length) parts.push(<Fragment key={`t${at}`}>{text.slice(at)}</Fragment>);
  return <p lang={lang}>{parts}</p>;
}
