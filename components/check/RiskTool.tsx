"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useMemo, useRef, useState } from "react";
import { longDate } from "@/components/format";
import Button from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select } from "@/components/ui/Field";
import { Link } from "@/i18n/navigation";
import {
  SEVERITY_ORDER,
  type RiskDetect,
  type RiskFinding,
  type RiskReport,
  type RiskSeverity,
} from "@/lib/check/risk-types";

type Lang = "hy" | "ru" | "en";

const AREA =
  "w-full rounded-[4px] border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

/** Colours of a severity; the text label always goes with them. */
const MARK: Record<RiskSeverity, string> = {
  critical: "bg-danger-soft decoration-danger",
  major: "bg-warn-soft decoration-warn",
  minor: "bg-surface-2 decoration-border-strong decoration-dashed",
};
const DOT: Record<RiskSeverity, string> = {
  critical: "bg-danger",
  major: "bg-warn",
  minor: "border border-fg bg-transparent",
};

/**
 * Step 17, «Анализ рисков»: the user gives a contract, agrees to send it to the model, confirms
 * its type and picks their side; the report lists what is missing, void, against their side or
 * unclear, each with the clause, the RA norm (quoted word for word) and a proposed wording.
 */
export default function RiskTool() {
  const t = useTranslations("Risks");
  const locale = useLocale() as Lang;
  const [tab, setTab] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<"detect" | "analyze" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<RiskDetect | null>(null);
  const [type, setType] = useState("");
  const [role, setRole] = useState("");
  const [date, setDate] = useState("");
  const [report, setReport] = useState<RiskReport | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const resultsRef = useRef<HTMLElement>(null);

  const typeInfo = doc?.types.find((x) => x.type === type);
  const fmt = (iso: string) => longDate(locale, iso);
  const errorText = (code: string) =>
    t.has(`error_${code}` as never)
      ? t(`error_${code}` as never)
      : t("error_failed");

  async function detect() {
    setBusy("detect");
    setError(null);
    setReport(null);
    try {
      const form = new FormData();
      form.set("consent", consent ? "1" : "0");
      if (tab === "file" && file) form.set("file", file);
      else form.set("text", text);
      const res = await fetch("/api/check/risks/detect", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as RiskDetect | { error: string };
      if ("error" in data) return setError(errorText(data.error));
      setDoc(data);
      const guess = data.types.find((x) => x.type === data.type && x.approved);
      const first = guess ?? data.types.find((x) => x.approved);
      setType(first?.type ?? "");
      setRole("");
      setDate(data.docDate ?? new Date().toISOString().slice(0, 10));
    } catch {
      setError(t("error_failed"));
    } finally {
      setBusy(null);
    }
  }

  async function analyze() {
    if (!doc || !type || !role) return;
    setBusy("analyze");
    setError(null);
    try {
      const res = await fetch("/api/check/risks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          paragraphs: doc.paragraphs,
          type,
          role,
          date,
          lang: locale,
          consent: true,
        }),
      });
      const data = (await res.json()) as RiskReport | { error: string };
      if ("error" in data) return setError(errorText(data.error));
      setReport(data);
      setSelected(null);
      requestAnimationFrame(() => resultsRef.current?.focus());
    } catch {
      setError(t("error_failed"));
    } finally {
      setBusy(null);
    }
  }

  async function exportAs(kind: "comments" | "changes" | "pdf") {
    if (!report) return;
    setExporting(kind);
    try {
      const res = await fetch(`/api/check/risks/export?format=${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ report, locale }),
      });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download =
        kind === "pdf" ? "contract-risks.pdf" : `contract-${kind}.docx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setError(t("error_failed"));
    } finally {
      setExporting(null);
    }
  }

  const whole = report?.findings.filter((f) => f.para === null) ?? [];
  const current = report?.findings.find((f) => f.id === selected) ?? null;
  const byPara = useMemo(() => {
    const m = new Map<number, RiskFinding[]>();
    for (const f of report?.findings ?? [])
      if (f.para !== null && f.start !== undefined)
        m.set(f.para, [...(m.get(f.para) ?? []), f]);
    return m;
  }, [report]);

  function pick(id: number) {
    setSelected(id);
    const el = document.querySelector(`[data-finding="${id}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <div
          role="tablist"
          aria-label={t("input")}
          className="border-border flex gap-1 border-b"
        >
          {(["file", "text"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                tab === k
                  ? "border-primary text-fg"
                  : "text-muted hover:text-fg border-transparent",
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
            void detect();
          }}
        >
          {tab === "file" ? (
            <Field label={t("file")} htmlFor="rk-file">
              <input
                id="rk-file"
                type="file"
                accept=".docx,.pdf,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="file:border-border-strong file:bg-surface file:text-fg hover:file:bg-surface-2 text-sm file:mr-3 file:rounded-[4px] file:border file:px-3 file:py-2 file:text-sm"
              />
            </Field>
          ) : (
            <Field label={t("text")} htmlFor="rk-text">
              <textarea
                id="rk-text"
                rows={10}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("textPlaceholder")}
                className={AREA}
              />
            </Field>
          )}
          <label className="flex max-w-[72ch] items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
            />
            <span>{t("consent")}</span>
          </label>
          <div>
            <Button
              type="submit"
              disabled={
                !!busy || !consent || (tab === "file" ? !file : !text.trim())
              }
            >
              {busy === "detect" ? t("detecting") : t("detect")}
            </Button>
          </div>
        </form>

        {doc && (
          <form
            className="border-border flex flex-col gap-4 border-t pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void analyze();
            }}
          >
            <p className="text-sm">
              {doc.type
                ? t("detected", {
                    type:
                      doc.types.find((x) => x.type === doc.type)?.title[
                        locale
                      ] ?? doc.type,
                  })
                : t("notDetected")}
            </p>
            <div className="flex flex-wrap items-end gap-4">
              <Field label={t("type")} htmlFor="rk-type" className="w-72">
                <Select
                  id="rk-type"
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value);
                    setRole("");
                  }}
                >
                  <option value="" disabled>
                    {t("pickType")}
                  </option>
                  {doc.types.map((x) => (
                    <option key={x.type} value={x.type} disabled={!x.approved}>
                      {x.title[locale]}
                      {!x.approved ? ` (${t("notApproved")})` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("role")} htmlFor="rk-role" className="w-64">
                <Select
                  id="rk-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    {t("pickRole")}
                  </option>
                  {typeInfo?.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title[locale]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("date")} htmlFor="rk-date" className="w-48">
                <Input
                  id="rk-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Button type="submit" disabled={!!busy || !type || !role}>
                {busy === "analyze" ? t("analyzing") : t("analyze")}
              </Button>
            </div>
            <p className="text-muted text-xs">{t("dateHint")}</p>
            {doc.types.every((x) => !x.approved) && (
              <p className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm">
                {t("noApproved")}
              </p>
            )}
          </form>
        )}
        {busy === "analyze" && (
          <p role="status" className="text-muted text-sm">
            {t("analyzingHint")}
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </section>

      {report && (
        <section
          ref={resultsRef}
          tabIndex={-1}
          aria-labelledby="rk-summary"
          className="flex flex-col gap-6 outline-none"
        >
          <header className="border-fg flex flex-col gap-3 border-t-2 pt-4">
            <h2 id="rk-summary" className="display text-[24px]">
              {t("counts", report.counts)}
            </h2>
            {report.summary && (
              <p className="max-w-[72ch] leading-relaxed">{report.summary}</p>
            )}
            {report.foreignLaw && (
              <p
                role="note"
                className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm"
              >
                {t("foreignLaw")}
              </p>
            )}
            <p className="text-muted text-sm">
              {t("meta", {
                date: fmt(report.date),
                dropped: report.dropped,
              })}
              {report.claimsChecked && ` ${t("claimsChecked")}`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={!!exporting}
                onClick={() => exportAs("comments")}
              >
                {exporting === "comments"
                  ? t("exporting")
                  : t("exportComments")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!!exporting}
                onClick={() => exportAs("changes")}
              >
                {exporting === "changes" ? t("exporting") : t("exportChanges")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!!exporting}
                onClick={() => exportAs("pdf")}
              >
                {exporting === "pdf" ? t("exporting") : t("exportPdf")}
              </Button>
            </div>
          </header>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="border-fg border-b-2 pb-2 font-semibold">
                {t("document")}
              </h3>
              <div className="flex max-w-[72ch] flex-col gap-3 font-serif leading-relaxed">
                {report.paragraphs.map((p, i) => (
                  <Para
                    key={i}
                    text={p}
                    lang={report.langs[i]}
                    findings={byPara.get(i) ?? []}
                    selected={selected}
                    onPick={setSelected}
                    label={(f) =>
                      `${t(`severity_${f.severity}`)}: ${t(`kind_${f.kind}`)}`
                    }
                  />
                ))}
              </div>
            </div>

            <aside className="flex flex-col gap-6 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
              {current && (
                <section
                  className="border-fg border-t-2 pt-3"
                  aria-live="polite"
                >
                  <FindingCard f={current} />
                </section>
              )}
              {whole.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="border-fg border-b-2 pb-2 font-semibold">
                    {t("whole")}
                  </h3>
                  <FindingList
                    list={whole}
                    selected={selected}
                    onPick={setSelected}
                  />
                </section>
              )}
              <section className="flex flex-col gap-2">
                <h3 className="border-fg border-b-2 pb-2 font-semibold">
                  {t("inClauses")}
                </h3>
                {report.findings.length - whole.length === 0 ? (
                  <p className="text-muted text-sm">{t("noFindings")}</p>
                ) : (
                  <FindingList
                    list={report.findings.filter((f) => f.para !== null)}
                    selected={selected}
                    onPick={pick}
                  />
                )}
              </section>
            </aside>
          </div>
          <p className="text-muted border-border border-t pt-3 text-xs">
            {t("disclaimer", { date: fmt(report.today) })}
          </p>
        </section>
      )}
    </div>
  );
}

function FindingList({
  list,
  selected,
  onPick,
}: {
  list: RiskFinding[];
  selected: number | null;
  onPick: (id: number) => void;
}) {
  const t = useTranslations("Risks");
  return (
    <ol className="flex flex-col">
      {list.map((f) => (
        <li key={f.id} className="border-border border-b">
          <button
            type="button"
            onClick={() => onPick(f.id)}
            aria-current={f.id === selected ? "true" : undefined}
            className={cn(
              "hover:bg-surface-2 flex w-full items-start gap-2 px-1 py-2 text-left text-sm",
              f.id === selected && "bg-surface-2",
            )}
          >
            <span
              aria-hidden
              className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${DOT[f.severity]}`}
            />
            <span className="flex flex-col">
              <span className="font-medium">
                {t(`kind_${f.kind}`)}
                {f.practice && (
                  <span className="text-muted font-normal">
                    {" "}
                    · {t("practiceShort")}
                  </span>
                )}
              </span>
              <span className="text-muted line-clamp-2">{f.explanation}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function FindingCard({ f }: { f: RiskFinding }) {
  const t = useTranslations("Risks");
  return (
    <article className="flex flex-col gap-2 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden
          className={`inline-block size-2.5 rounded-full ${DOT[f.severity]}`}
        />
        <span className="font-semibold">{t(`severity_${f.severity}`)}</span>
        <span className="text-muted">{t(`kind_${f.kind}`)}</span>
      </p>
      {f.clause && (
        <blockquote className="border-border-strong border-l-2 pl-3 font-serif">
          {f.clause}
        </blockquote>
      )}
      <p className="leading-relaxed">{f.explanation}</p>
      {f.address && f.normHref ? (
        <div className="flex flex-col gap-1">
          <Link
            href={f.normHref}
            className="text-primary num text-xs font-medium hover:underline"
          >
            {f.normLabel}
          </Link>
          {f.normQuote && (
            <q lang="hy" className="font-serif text-[13.5px] leading-snug">
              {f.normQuote}
            </q>
          )}
          {f.editionDiffers && (
            <p className="text-warn text-xs">{t("editionDiffers")}</p>
          )}
        </div>
      ) : (
        f.practice && <p className="text-muted text-xs">{t("practiceNote")}</p>
      )}
      {f.fix && (
        <div className="flex flex-col gap-1">
          <span className="text-muted text-xs">{t("fix")}</span>
          <p className="bg-ok-soft rounded-[3px] px-3 py-2 font-serif leading-relaxed">
            {f.fix}
          </p>
        </div>
      )}
    </article>
  );
}

function Para({
  text,
  lang,
  findings,
  selected,
  onPick,
  label,
}: {
  text: string;
  lang: string;
  findings: RiskFinding[];
  selected: number | null;
  onPick: (id: number) => void;
  label: (f: RiskFinding) => string;
}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  const sorted = [...findings].sort(
    (a, b) =>
      a.start! - b.start! ||
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );
  for (const f of sorted) {
    if (f.start! < at) continue;
    if (f.start! > at)
      parts.push(<Fragment key={`t${at}`}>{text.slice(at, f.start)}</Fragment>);
    parts.push(
      <button
        key={f.id}
        type="button"
        data-finding={f.id}
        onClick={() => onPick(f.id)}
        aria-pressed={selected === f.id}
        aria-label={label(f)}
        className={cn(
          "rounded-[2px] px-0.5 text-left underline decoration-2 underline-offset-4",
          MARK[f.severity],
          selected === f.id && "ring-fg ring-2 ring-offset-1",
        )}
      >
        {text.slice(f.start, f.end)}
      </button>,
    );
    at = f.end!;
  }
  if (at < text.length)
    parts.push(<Fragment key={`t${at}`}>{text.slice(at)}</Fragment>);
  return <p lang={lang}>{parts}</p>;
}
