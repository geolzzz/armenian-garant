"use client";

import { useLocale, useTranslations } from "next-intl";
import { longDate } from "@/components/format";
import { Link } from "@/i18n/navigation";
import type { CheckRef } from "@/lib/check/types";
import { STATUS_DOT } from "./status";

export interface MeaningHint {
  verdict: "fits" | "maybe_not";
  note: string;
  quote: string | null;
}

/** Details of one reference: what is wrong, the norm now and then, where to go. */
export default function RefCard({
  r,
  meaning,
}: {
  r: CheckRef;
  meaning?: MeaningHint;
}) {
  const t = useTranslations("Check");
  const te = useTranslations("Explained");
  const locale = useLocale();
  const date = (d?: string | null) =>
    longDate(locale, d);
  const external = (href: string) => /^https?:/.test(href);

  return (
    <div className="flex flex-col gap-3 text-sm" aria-live="polite">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className={`inline-block size-2.5 shrink-0 rounded-full ${STATUS_DOT[r.status]}`}
        />
        <span className="font-semibold">{t(`one_${r.status}`)}</span>
      </div>
      <p className="leading-snug">{t(`reason_${r.reason}`)}</p>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-muted">{t("inDocument")}</dt>
        <dd className="font-medium">{r.text}</dd>
        {r.act && (
          <>
            <dt className="text-muted">{t("act")}</dt>
            <dd lang="hy">
              {external(r.act.href) ? (
                <a href={r.act.href} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                  {r.act.title || r.act.number}
                </a>
              ) : (
                <Link href={r.act.href} className="text-primary hover:underline">
                  {r.act.title}
                </Link>
              )}
              {r.act.number && <span className="text-muted"> ({r.act.number})</span>}
            </dd>
          </>
        )}
      </dl>

      {r.lost && (r.lost.date || r.lost.act) && (
        <p className="text-danger">
          {r.lost.date && t("lostOn", { date: date(r.lost.date) })}
          {r.lost.act && (
            <>
              {r.lost.date ? ", " : ""}
              {r.lost.actHref ? (
                <a href={r.lost.actHref} target="_blank" rel="noreferrer" className="underline">
                  {t("lostBy", { act: r.lost.act })}
                </a>
              ) : (
                t("lostBy", { act: r.lost.act })
              )}
            </>
          )}
        </p>
      )}

      {r.changes && r.changes.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="text-muted text-xs">{t("changes")}</h4>
          <ul className="flex flex-col gap-0.5">
            {r.changes.map((c, i) => (
              <li key={i} className="num">
                {date(c.date)},{" "}
                {c.actHref ? (
                  <a href={c.actHref} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {c.act}
                  </a>
                ) : (
                  c.act
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {r.future && r.future.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="text-muted text-xs">{t("future")}</h4>
          <ul className="num">
            {r.future.map((f, i) => (
              <li key={i}>
                {date(f.date)}
                {f.act ? `, ${f.act}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {r.explained && r.explained.length > 0 && (
        <div className="border-changed bg-changed-soft flex flex-col gap-1 border-l-4 px-3 py-2">
          <h4 className="text-xs font-semibold">{te("homeLine")}</h4>
          <ul className="flex flex-col gap-1">
            {r.explained.map((x) => (
              <li key={x.id}>
                <span className="num text-muted text-xs">{date(x.date)}</span>{" "}
                {x.summary[locale as "hy" | "ru" | "en"]}{" "}
                <Link
                  href={`/acts/${x.editionId}`}
                  className="text-primary text-xs hover:underline"
                >
                  {te("more")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.oldText && (
        <div className="flex flex-col gap-1">
          <h4 className="text-muted text-xs">{t("oldText")}</h4>
          <p lang="hy" className="border-border-strong border-l-2 pl-3 font-serif whitespace-pre-line">
            {r.oldText}
          </p>
        </div>
      )}
      {r.normText && (
        <div className="flex flex-col gap-1">
          <h4 className="text-muted text-xs">{t("currentText")}</h4>
          <p lang="hy" className="bg-surface-2 max-h-64 overflow-y-auto rounded-[3px] px-3 py-2 font-serif whitespace-pre-line">
            {r.normText}
          </p>
        </div>
      )}

      {meaning && (
        <div
          className={
            meaning.verdict === "maybe_not"
              ? "bg-warn-soft text-warn rounded-[3px] px-3 py-2"
              : "bg-surface-2 rounded-[3px] px-3 py-2"
          }
        >
          <p className="font-semibold">
            {meaning.verdict === "maybe_not" ? t("meaningMaybe") : t("meaningFits")}
          </p>
          <p>{meaning.note}</p>
          {meaning.quote && (
            <p lang="hy" className="mt-1 font-serif">
              «{meaning.quote}»
            </p>
          )}
          <p className="text-muted mt-1 text-xs">{t("meaningHint")}</p>
        </div>
      )}

      {r.suggestions && r.suggestions.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="text-muted text-xs">{t("suggestions")}</h4>
          <ul className="flex flex-col gap-0.5">
            {r.suggestions.map((s) => (
              <li key={s.href}>
                <Link href={s.href} lang="hy" className="text-primary hover:underline">
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {r.href && (
          <Link href={r.href} className="text-primary font-medium hover:underline">
            {t("open")}
          </Link>
        )}
        {r.compareHref && (
          <Link href={r.compareHref} className="text-primary font-medium hover:underline">
            {t("compare")}
          </Link>
        )}
      </div>
    </div>
  );
}
