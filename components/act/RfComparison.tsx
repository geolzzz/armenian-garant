"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { addressShort } from "@/lib/cite";
import type { CompareRfResult, RfCite, RfRow } from "@/lib/ai/compare-rf";
import type { Lang } from "@/lib/data/types";
import { formatDate } from "../format";
import { cn } from "../ui/cn";

export type RfOk = Extract<CompareRfResult, { status: "ok" }>;
export type RfStatus =
  "none" | "failed" | "rate_limited" | "not_configured" | "ok";

/** POST /api/compare-rf: an Armenian article ("233594:art113") compared with Russian law. */
export async function fetchRfCompare(
  address: string,
  lang: Lang,
  signal?: AbortSignal,
): Promise<{ status: Exclude<RfStatus, "ok"> } | RfOk> {
  try {
    const res = await fetch("/api/compare-rf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, lang }),
      signal,
    });
    const data = (await res.json()) as { status: string } & Partial<RfOk>;
    if (data.status === "ok") return data as RfOk;
    if (
      data.status === "none" ||
      data.status === "rate_limited" ||
      data.status === "not_configured"
    )
      return { status: data.status };
    return { status: "failed" };
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return { status: "failed" };
  }
}

/** "art-180-p1-pt3" from "233594:art180:p1:pt3". */
function anchorOf(address: string): string {
  const m = address.match(/art([^:]+)(?::p([^:]+))?(?::pt([^:]+))?/);
  if (!m) return "";
  return ["art", m[1], m[2] && `p${m[2]}`, m[3] && `pt${m[3]}`]
    .filter(Boolean)
    .join("-");
}

/** The newest edition date among the Russian acts shown. */
export function rfAsOf(data: RfOk): string | undefined {
  return data.rf
    .map((x) => x.as_of)
    .filter((x): x is string => !!x)
    .sort()
    .at(-1);
}

/**
 * Step 16. The comparison itself: the Russian norms, then differences, what is the same and the
 * practical upshot, each row with verbatim quotes from the Armenian and the Russian text. Used by
 * the «Как в России» panel and by the «Сравнить с РФ» mode of the AI lawyer.
 */
export function RfComparison({
  data,
  locale,
  onNavigate,
  headingLevel = 3,
  idPrefix = "rf",
}: {
  data: RfOk;
  locale: Lang;
  onNavigate?: () => void;
  headingLevel?: 3 | 4;
  idPrefix?: string;
}) {
  const t = useTranslations("CompareRf");
  const H = `h${headingLevel}` as "h3" | "h4";
  const rfActOf = (address: string) =>
    data.rf.find((x) => address.startsWith(x.address))?.act ?? "";

  const cite = (c: RfCite, side: "ra" | "rf") => (
    <li key={c.address + c.quote} className="flex flex-col gap-0.5">
      {side === "ra" ? (
        <Link
          href={`/acts/${data.ra.act_id}#${anchorOf(c.address)}`}
          onClick={onNavigate}
          className="text-primary num text-xs font-medium hover:underline"
        >
          {addressShort(c.address, locale)}
        </Link>
      ) : (
        <span className="num text-muted text-xs font-medium">
          {addressShort(c.address, locale)}{" "}
          <span lang="ru">{rfActOf(c.address)}</span>
        </span>
      )}
      <q
        lang={side === "ra" ? "hy" : "ru"}
        className="font-serif text-[13.5px] leading-snug"
      >
        {c.quote}
      </q>
    </li>
  );

  const quotes = (list: RfCite[], side: "ra" | "rf") =>
    list.length ? (
      <ul className="flex flex-col gap-2">{list.map((c) => cite(c, side))}</ul>
    ) : (
      <span className="text-muted text-xs">{t("noQuote")}</span>
    );

  const rows = (list: RfRow[], kind: "differences" | "same" | "practical") => (
    <table className="w-full border-collapse text-left text-[13px]">
      <caption className="border-fg border-b-2 pb-1.5 text-left font-sans text-[15px] font-bold">
        {t(kind)}
      </caption>
      <thead className="sr-only sm:not-sr-only">
        <tr className="text-muted text-xs">
          <th scope="col" className="w-1/2 py-1.5 pr-3 font-medium">
            {t("ra")}
          </th>
          <th scope="col" className="w-1/2 py-1.5 font-medium">
            {t("rf")}
          </th>
        </tr>
      </thead>
      {list.map((r, i) => (
        <tbody key={i} className="border-border border-t">
          <tr>
            <th
              scope="rowgroup"
              colSpan={2}
              className="pt-2.5 pb-1.5 text-[14px] leading-snug font-semibold"
            >
              {kind === "differences" && r.aspect && r.aspect !== "other" && (
                <span className="text-muted mr-1.5 text-xs font-normal">
                  {t(`aspect_${r.aspect}`)}:
                </span>
              )}
              {r.text}
            </th>
          </tr>
          <tr className="align-top">
            <td className="pr-3 pb-3">
              <span className="text-muted mb-1 block text-[11px] sm:hidden">
                {t("ra")}
              </span>
              {quotes(r.ra, "ra")}
            </td>
            <td className="pb-3">
              <span className="text-muted mb-1 block text-[11px] sm:hidden">
                {t("rf")}
              </span>
              {quotes(r.rf, "rf")}
            </td>
          </tr>
        </tbody>
      ))}
    </table>
  );

  const empty =
    !data.differences.length && !data.same.length && !data.practical.length;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={`${idPrefix}-norms`} className="flex flex-col">
        <H
          id={`${idPrefix}-norms`}
          className="border-fg border-b-2 pb-1.5 text-[15px] font-bold"
        >
          {t("rfNorms")}
        </H>
        <ul>
          {data.rf.map((x) => (
            <li
              key={x.address}
              className="border-border flex flex-col gap-0.5 border-b py-2 text-[13px]"
            >
              <span lang="ru" className="font-medium">
                {t("rfArticle", { number: x.number })} {x.act}. {x.title}
              </span>
              <span className="text-muted text-xs">
                {x.match === "partial" && `${t("partial")}. `}
                {x.as_of &&
                  t("editionAsOf", { date: formatDate(locale, x.as_of) })}{" "}
                <a
                  href={x.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {t("source")}
                </a>
              </span>
            </li>
          ))}
        </ul>
      </section>
      {data.differences.length > 0 && rows(data.differences, "differences")}
      {data.same.length > 0 && rows(data.same, "same")}
      {data.practical.length > 0 && rows(data.practical, "practical")}
      {empty && <p className="text-muted text-sm">{t("empty")}</p>}
    </div>
  );
}

/** The two lines every comparison carries: Armenian law applies; how the text was made. */
export function RfNotice({
  data,
  locale,
  className,
}: {
  data: RfOk;
  locale: Lang;
  className?: string;
}) {
  const t = useTranslations("CompareRf");
  const asOf = rfAsOf(data);
  return (
    <div className={cn("text-muted flex flex-col gap-1 text-xs", className)}>
      <p className="text-fg">
        {t("disclaimer", { date: asOf ? formatDate(locale, asOf) : "—" })}
      </p>
      <p>
        {t("aiNote")}
        {data.claims_checked && ` ${t("claimsChecked")}`}
      </p>
    </div>
  );
}
