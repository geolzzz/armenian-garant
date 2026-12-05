import type { Metadata } from "next";
import { normShort } from "@/lib/cite";
import { displayCase, localTitle } from "@/components/titles";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import { ARTICLE } from "@/components/act/labels";
import { formatDate } from "@/components/format";
import {
  positionLang,
  positionText,
  topicLang,
  topicOf,
} from "@/components/practice/labels";
import { ExternalIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { getTitleIndex,
  getDecision,
  getDecisionPositions,
  getPracticeActs,
  getPracticeIndex,
} from "@/lib/data";
import { parseAddress } from "@/lib/data/address";
import type { Decision, DecisionNorm, Lang } from "@/lib/data/types";
import { decisionIndex } from "@/lib/practice-counts";
import { normAnchor } from "@/lib/search/citation";
import {
  findDecisionLinks,
  type DecisionIndex,
  type DecisionLink,
} from "@/lib/xref/decisions";

type Props = PageProps<"/[locale]/practice/[id]">;
const ARLIS = "https://www.arlis.am/hy/acts/";

function heading(
  t: Awaited<ReturnType<typeof getTranslations<"Practice">>>,
  d: { court: string; case_number: string | null },
) {
  return d.court === "constitutional"
    ? t("headingCc", { number: d.case_number ?? "" })
    : t("headingCass", { number: d.case_number ?? "" });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("Practice");
  const item = (await getPracticeIndex()).find((d) => d.id === id);
  return { title: item ? heading(t, item) : t("title") };
}

/** Href of a norm address in the working set: the act card at the article's anchor. */
function normHref(address: string): string | null {
  const a = parseAddress(address);
  if (!a?.article) return null;
  return `/acts/${a.arlisId}#${normAnchor(a.article, a.part, a.point)}`;
}

/** A paragraph with its references to norms and to other decisions turned into links. */
function Paragraph({
  text,
  links,
  decisions,
}: {
  text: string;
  links: [number, number, number, string][];
  decisions: DecisionLink[];
}) {
  const all = [
    ...links.flatMap(([, start, end, address]) => {
      const href = normHref(address);
      return href ? [{ start, end, href }] : [];
    }),
    ...decisions,
  ].sort((a, b) => a.start - b.start);
  if (!all.length) return <>{text}</>;
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const { start, end, href } of all) {
    if (start < at) continue;
    out.push(text.slice(at, start));
    out.push(
      <Link
        key={start}
        href={href}
        className="text-primary underline decoration-[color-mix(in_srgb,var(--primary)_35%,transparent)] underline-offset-[3px] hover:decoration-current"
      >
        {text.slice(start, end)}
      </Link>,
    );
    at = end;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

async function Body({ id }: { id: string }) {
  const [t, format, locale] = await Promise.all([
    getTranslations("Practice"),
    getFormatter(),
    getLocale(),
  ]);
  const item = (await getPracticeIndex()).find((d) => d.id === id);
  if (!item) notFound();
  const [decision, positions, acts] = await Promise.all([
    getDecision(id),
    getDecisionPositions(id),
    getPracticeActs(),
  ]);
  const tix = await getTitleIndex();
  const nameOf = (id: number | null | undefined, hy: string | null | undefined) =>
    localTitle({ ...(id ? tix.titles[String(id)] : {}), hy: hy ?? "" }, locale as Lang, hy ?? "");
  const d = (iso?: string | null) => formatDate(format, iso);
  const topic = topicOf(item, locale);
  const art = ARTICLE[locale as Lang];

  // Norms grouped by act, the court's own tags first.
  const groups = new Map<number, DecisionNorm[]>();
  for (const n of decision?.norms ?? [])
    groups.set(n.base, [...(groups.get(n.base) ?? []), n]);

  const meta: [string, React.ReactNode][] = [
    [t("court"), t(`court_${item.court}`)],
  ];
  if (item.chamber) meta.push([t("chamber"), t(`chamber_${item.chamber}`)]);
  if (item.case_number)
    meta.push([
      item.court === "constitutional" ? t("number") : t("caseNumber"),
      item.case_number,
    ]);
  if (item.date) meta.push([t("date"), d(item.date)]);
  if (item.outcome && item.outcome !== "other")
    meta.push([t("outcome"), t(`outcome_${item.outcome}`)]);

  return (
    <article className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <nav aria-label="breadcrumb" className="text-muted text-sm">
          <Link
            href="/practice"
            className="hover:text-fg underline-offset-4 hover:underline"
          >
            {t("title")}
          </Link>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span className="num">{item.case_number ?? item.id}</span>
        </nav>
        <h1 className="display max-w-[34ch] text-[28px] text-balance sm:text-[36px]">
          {heading(t, item)}
        </h1>
        {topic && (
          <p lang={topicLang(item, locale)} className="max-w-[70ch] text-[17px] leading-snug">
            {topic}
            {item.topic_auto && (
              <span className="text-muted ml-2 text-xs" data-topic-auto={item.topic_auto}>
                {t(item.topic_auto === "norm" ? "topicNorm" : "topicAuto")}
              </span>
            )}
          </p>
        )}
        {(item.title || (!topic && item.subject)) && (
          <p lang="hy" className="text-muted max-w-[70ch] text-sm leading-snug">
            {item.title ? displayCase(item.title, "hy") : item.subject}
          </p>
        )}
        <dl className="border-fg num mt-2 border-t-2 text-sm">
          {meta.map(([k, v]) => (
            <div
              key={k}
              className="border-border grid grid-cols-[9rem_minmax(0,1fr)] gap-4 border-b py-2 sm:grid-cols-[12rem_minmax(0,1fr)]"
            >
              <dt className="text-muted">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a
            href={item.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
          >
            {t("openSource")} <ExternalIcon className="size-4" />
          </a>
          {decision?.text_file && decision.text_file !== item.source_url && (
            <a
              href={decision.text_file}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
            >
              {t("openFile")} <ExternalIcon className="size-4" />
            </a>
          )}
        </p>
        {decision && (
          <p className="text-muted text-[13px]">
            {decision.data_source}
            {decision.fetched_at &&
              ` · ${t("fetched", { date: d(decision.fetched_at.slice(0, 10)) })}`}
          </p>
        )}
      </header>

      {positions && positions.positions.length > 0 && (
        <section aria-labelledby="positions" className="flex flex-col gap-3">
          <div className="border-fg flex flex-wrap items-baseline justify-between gap-2 border-b-2 pb-2">
            <h2 id="positions" className="font-semibold">
              {t("positions")}
            </h2>
            <span className="bg-warn-soft text-warn rounded-[3px] px-1.5 text-xs leading-5 font-medium">
              {t("aiBadge")}
            </span>
          </div>
          <ol className="flex flex-col gap-5">
            {positions.positions.map((p, i) => (
              <li key={i} className="flex flex-col gap-2">
                <p lang={positionLang(locale)} className="leading-relaxed">
                  {positionText(p, locale)}
                </p>
                <blockquote
                  lang="hy"
                  className="prose-law border-primary bg-primary-soft border-l-4 px-4 py-2 text-[15px]"
                >
                  <span className="text-muted mb-1 block font-sans text-xs">
                    {t("quote")}
                  </span>
                  «{p.quote}»
                </blockquote>
              </li>
            ))}
          </ol>
          <p className="text-muted text-xs">{t("aiNoteLong")}</p>
        </section>
      )}

      {groups.size > 0 && (
        <section aria-labelledby="norms" className="flex flex-col gap-3">
          <h2 id="norms" className="border-fg border-b-2 pb-2 font-semibold">
            {t("norms")}
          </h2>
          <ul className="flex flex-col">
            {[...groups.entries()].map(([base, list]) => {
              const a = acts[String(base)];
              const inSet = a?.act_id;
              return (
                <li key={base} className="border-border border-b py-2.5">
                  {inSet ? (
                    <Link
                      href={`/acts/${a.act_id}`}
                      lang={nameOf(a.act_id, a.title).lang}
                      className="hover:text-primary font-medium"
                    >
                      {nameOf(a.act_id, a.title).text}
                    </Link>
                  ) : a?.arlis_id ? (
                    <a
                      href={`${ARLIS}${a.arlis_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      lang="hy"
                      className="hover:text-primary inline-flex items-center gap-1 font-medium"
                    >
                      {displayCase(a.title ?? "", "hy")} <ExternalIcon className="size-3.5" />
                    </a>
                  ) : (
                    <span className="font-medium">{a?.title ? displayCase(a.title, "hy") : base}</span>
                  )}
                  {!inSet && (
                    <span className="text-muted ml-2 text-xs">
                      {t("notInSet")}
                    </span>
                  )}
                  <p className="num mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    {list.map((n) => {
                      const label = normShort(
                        { article: n.article, part: n.part ?? undefined, point: n.point ?? undefined },
                        locale as Lang,
                      );
                      const href = n.address ? normHref(n.address) : null;
                      return (
                        <span
                          key={`${n.article}-${n.part}-${n.point}`}
                          className="inline-flex items-baseline gap-1"
                        >
                          {href ? (
                            <Link
                              href={href}
                              className="text-primary hover:underline"
                            >
                              {label}
                            </Link>
                          ) : (
                            <span>{label}</span>
                          )}
                          {n.edition_id && n.address && (
                            <Link
                              href={`/acts/${n.edition_id}#${normAnchor(n.article, n.part ?? undefined, n.point ?? undefined)}`}
                              title={t("editionAtDate")}
                              className="text-muted text-xs hover:underline"
                            >
                              ({t("editionShort")})
                            </Link>
                          )}
                          {n.tagged && (
                            <span
                              title={t("taggedHint")}
                              className="text-accent text-xs"
                              aria-label={t("taggedHint")}
                            >
                              ●
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </p>
                </li>
              );
            })}
          </ul>
          <p className="text-muted text-xs">{t("normsNote")}</p>
        </section>
      )}

      <section aria-labelledby="text" className="flex flex-col gap-3">
        <h2 id="text" className="border-fg border-b-2 pb-2 font-semibold">
          {t("text")}
        </h2>
        {decision?.paragraphs.length ? (
          <DecisionText
            decision={decision}
            id={id}
            index={await decisionIndex()}
          />
        ) : (
          <p className="text-muted">{t("noText")}</p>
        )}
      </section>
    </article>
  );
}

function DecisionText({
  decision,
  id,
  index,
}: {
  decision: Decision;
  id: string;
  index: DecisionIndex;
}) {
  const byPara = new Map<number, [number, number, number, string][]>();
  for (const l of decision.links ?? [])
    byPara.set(l[0], [...(byPara.get(l[0]) ?? []), l]);
  return (
    <div lang="hy" className="prose-law flex flex-col gap-3">
      {decision.paragraphs.map((p, i) => (
        <p key={i}>
          <Paragraph
            text={p}
            links={byPara.get(i) ?? []}
            decisions={findDecisionLinks(p, index, id)}
          />
        </p>
      ))}
    </div>
  );
}

async function Page({ params }: { params: Props["params"] }) {
  const { id } = await params;
  return <Body id={id} />;
}

export default function DecisionPage(props: Props) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col">
      <Suspense fallback={<ActListSkeleton />}>
        <Page params={props.params} />
      </Suspense>
    </div>
  );
}
