import JournalRecorder from "@/components/JournalRecorder";
import { normShort } from "@/lib/cite";
import { localTitle } from "@/components/titles";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import ActRow from "@/components/ActRow";
import EmptyState from "@/components/EmptyState";
import SearchBox from "@/components/SearchBox";
import AdvancedSearch from "@/components/search/AdvancedSearch";
import AiSearch from "@/components/search/AiSearch";
import AskCard from "@/components/search/AskCard";
import { searchPractice } from "@/lib/practice-search";
import { faqText, searchFaq } from "@/lib/faq";
import { cn } from "@/components/ui/cn";
import Highlighted from "@/components/search/Highlighted";
import Skeleton from "@/components/ui/Skeleton";
import { SearchIcon } from "@/components/ui/icons";
import { ARTICLE } from "@/components/act/labels";
import { Link } from "@/i18n/navigation";
import { aiConfigured } from "@/lib/ai/client";
import { getTitleIndex, getActFacets } from "@/lib/data";
import type { ActListItem, ActSummary, Lang } from "@/lib/data/types";
import { getSearchEngine, search, type SearchParams } from "@/lib/search";
import { queryStringOf, searchParamsFrom } from "@/lib/search/params";

type Props = PageProps<"/[locale]/search">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Search");
  return { title: t("title") };
}

/**
 * A query that reads like a question in plain words (not a reference, not a quoted phrase, at
 * least three words or a question mark): the AI rewrite is worth a model call.
 */
function looksLikeQuestion(q: string): boolean {
  if (/["«»“”]/.test(q)) return false;
  const words = q
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}{2,}/u.test(w));
  return words.length >= 3 || (q.trim().endsWith("?") && words.length >= 2);
}

/** Link to a norm that opens the act with the same words highlighted. */
function normHref(actId: number, anchor: string, q: string) {
  return `/acts/${actId}?find=${encodeURIComponent(q)}#${anchor}`;
}

async function Results({
  searchParams,
}: {
  searchParams: Props["searchParams"];
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as Lang;
  const params = searchParamsFrom(await searchParams);
  const [engine, facets] = await Promise.all([
    getSearchEngine(),
    getActFacets(),
  ]);
  const res = params.q ? await search(params) : null;
  const [practice, faq] = params.q
    ? await Promise.all([
        searchPractice({ q: params.q }),
        searchFaq(params.q, 3),
      ])
    : [null, null];
  // Official titles from the working set, then AI translations of titles (B1).
  const tix = await getTitleIndex();
  const titles = (a: ActSummary) => ({
    ...tix.titles[String(a.lang === "hy" ? a.arlis_id : a.original_id)],
    ...engine.titlesOf(a),
  });
  const local = (a: ActSummary) =>
    localTitle({ ...titles(a), [a.lang]: a.title }, locale as Lang, a.title);
  const titleIn = (a: ActSummary) => local(a).text;
  const asRow = (a: ActSummary): ActListItem => ({ ...a, titles: titles(a) });

  // Active filters as removable chips: each chip links to the same search without it.
  const label = (ns: string, key: string) =>
    t.has(`${ns}.${key}` as never) ? t(`${ns}.${key}` as never) : key;
  const chips: { name: string; without: Partial<SearchParams> }[] = [];
  if (params.type)
    chips.push({
      name: `${t("Acts.type")}: ${label("ActType", params.type)}`,
      without: { type: undefined },
    });
  if (params.status)
    chips.push({
      name: `${t("Acts.status")}: ${label("ActStatus", params.status)}`,
      without: { status: undefined },
    });
  if (params.organ)
    chips.push({
      name: `${t("Acts.organ")}: ${label("Organ", params.organ)}`,
      without: { organ: undefined },
    });
  if (params.yearFrom || params.yearTo)
    chips.push({
      name: `${params.yearFrom ?? "…"}–${params.yearTo ?? "…"}`,
      without: { yearFrom: undefined, yearTo: undefined },
    });
  if (params.lang)
    chips.push({
      name: `${t("Search.docLang")}: ${t(`Lang.${params.lang}`)}`,
      without: { lang: undefined },
    });
  if (params.mode && params.mode !== "auto")
    chips.push({
      name: t(
        `Search.mode${params.mode[0].toUpperCase()}${params.mode.slice(1)}` as never,
      ),
      without: { mode: undefined },
    });
  if (params.scope === "titles")
    chips.push({
      name: t("Search.whereTitles"),
      without: { scope: undefined },
    });
  const scopedAct = params.actId
    ? res?.groups.find((g) => g.act.arlis_id === params.actId)?.act
    : undefined;
  if (params.actId)
    chips.push({
      name: t("Search.searchInAct", {
        act: scopedAct ? titleIn(scopedAct) : String(params.actId),
      }),
      without: { actId: undefined },
    });
  if (params.within)
    chips.push({
      name: t("Search.withinChip", { q: params.within }),
      without: { within: undefined },
    });
  const advancedOpen = chips.length > 0;

  const interp = res?.interpretation;
  // Counters by kind of material, all from this query and its filters; kinds the base has no data
  // for yet are shown greyed out. "All" is the sum of the kinds (fix-review-01, A4).
  const all = res
    ? res.groupCounts.laws + res.groupCounts.sub + (practice?.total ?? 0) + (faq?.total ?? 0)
    : 0;
  const kinds: {
    key: string;
    label: string;
    count: number;
    href?: string;
    current?: boolean;
  }[] = [
    {
      key: "all",
      label: t("Search.kind_all"),
      count: all,
      href: `/search?${queryStringOf({ ...params, group: undefined })}`,
      current: !params.group,
    },
    {
      key: "laws",
      label: t("Search.kind_laws"),
      count: res?.groupCounts.laws ?? 0,
      href: `/search?${queryStringOf({ ...params, group: "laws" })}`,
      current: params.group === "laws",
    },
    {
      key: "sub",
      label: t("Search.kind_sub"),
      count: res?.groupCounts.sub ?? 0,
      href: `/search?${queryStringOf({ ...params, group: "sub" })}`,
      current: params.group === "sub",
    },
    {
      key: "practice",
      label: t("Search.kind_practice"),
      count: practice?.total ?? 0,
      href: practice?.total
        ? `/practice?q=${encodeURIComponent(params.q)}`
        : undefined,
      current: false,
    },
    {
      key: "faq",
      label: t("Search.kind_faq"),
      count: faq?.total ?? 0,
      href: faq?.total ? `/faq?q=${encodeURIComponent(params.q)}` : undefined,
      current: false,
    },
    { key: "clarifications", label: t("Search.kind_clarifications"), count: 0 },
    { key: "drafts", label: t("Search.kind_drafts"), count: 0 },
  ];

  return (
    <div className="flex flex-col gap-5">
      {params.q && <JournalRecorder kind="search" q={params.q} />}
      <SearchBox
        key={params.q}
        size="lg"
        defaultValue={params.q}
        autoFocus={!params.q}
        within={params.q || undefined}
        keep={queryStringOf({ ...params, q: "", within: undefined })}
      />
      <AdvancedSearch
        key={queryStringOf(params)}
        value={params}
        facets={facets}
        open={advancedOpen && !res}
      />

      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <li key={c.name}>
              <Link
                href={`/search?${queryStringOf({ ...params, ...c.without })}`}
                aria-label={t("Search.removeFilter", { name: c.name })}
                className="border-border-strong hover:border-fg flex items-center gap-2 rounded-[3px] border py-1 pr-2 pl-3 text-sm"
              >
                {c.name}
                <span aria-hidden className="text-muted text-base leading-none">
                  ×
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!res ? (
        <EmptyState icon={<SearchIcon />} title={t("Search.prompt")}>
          <p>{t("Search.lead")}</p>
          <ul className="mt-3 flex flex-col gap-1 text-left text-sm">
            <li>{t("SearchBox.tipCitation")}</li>
            <li>{t("SearchBox.tipWords")}</li>
            <li>{t("SearchBox.tipPhrase")}</li>
          </ul>
        </EmptyState>
      ) : (
        <div
          className="grid grid-cols-1 gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10"
          data-total={res?.totalHits ?? 0}
        >
          <aside
            aria-label={t("Search.kindsTitle")}
            className="flex flex-wrap gap-x-6 gap-y-2 text-sm lg:flex-col lg:flex-nowrap lg:gap-6"
          >
            <nav className="flex flex-wrap gap-x-4 gap-y-1 lg:flex-col lg:gap-0">
              <h2 className="border-fg hidden border-b-2 pb-1.5 font-semibold lg:block">
                {t("Search.kindsTitle")}
              </h2>
              {kinds.map((k) =>
                k.href ? (
                  <Link
                    key={k.key}
                    href={k.href}
                    aria-current={k.current ? "true" : undefined}
                    className={cn(
                      "border-border hover:text-primary flex justify-between gap-2 py-1 lg:gap-3 lg:border-b lg:py-2",
                      k.current && "text-primary font-semibold",
                    )}
                  >
                    <span>{k.label}</span>
                    <span className="num" data-kind={k.key} data-count={k.count}>
                      {k.count}
                    </span>
                  </Link>
                ) : (
                  <span
                    key={k.key}
                    title={t("Search.kindSoon")}
                    className="border-border text-muted hidden justify-between gap-3 border-b py-2 lg:flex"
                  >
                    <span>{k.label}</span>
                    <span className="num" data-kind={k.key} data-count={k.count}>
                      {k.count}
                    </span>
                  </span>
                ),
              )}
            </nav>
            <nav className="flex flex-wrap gap-x-4 gap-y-1 lg:flex-col lg:gap-0">
              <h2 className="border-fg hidden border-b-2 pb-1.5 font-semibold lg:block">
                {t("Search.sortTitle")}
              </h2>
              {(["relevance", "date"] as const).map((o) => (
                <Link
                  key={o}
                  href={`/search?${queryStringOf({ ...params, sort: o === "date" ? "date" : undefined })}`}
                  aria-current={
                    (params.sort ?? "relevance") === o ? "true" : undefined
                  }
                  className={cn(
                    "border-border hover:text-primary py-1 lg:border-b lg:py-2",
                    (params.sort ?? "relevance") === o &&
                      "text-primary font-semibold",
                  )}
                >
                  {t(`Search.sort_${o}`)}
                </Link>
              ))}
            </nav>
          </aside>
          <div className="flex min-w-0 flex-col gap-5">
            {faq && faq.items.length > 0 && !params.actId && !params.within && (
              <section
                aria-labelledby="faq-hits"
                className="border-border flex flex-col gap-1 border-b pb-3"
              >
                <h2
                  id="faq-hits"
                  className="text-muted flex items-baseline justify-between gap-3 text-sm font-semibold"
                >
                  {t("Search.kind_faq")}
                  {faq.total > faq.items.length && (
                    <Link
                      href={`/faq?q=${encodeURIComponent(params.q)}`}
                      className="text-primary font-medium hover:underline"
                    >
                      {t("Search.faqAll", { count: faq.total })}
                    </Link>
                  )}
                </h2>
                <ul className="flex flex-col">
                  {faq.items.map((q) => (
                    <li key={q.id}>
                      <Link
                        href={`/faq/${q.id}`}
                        className="text-primary block py-1 leading-snug underline-offset-2 hover:underline"
                      >
                        {faqText(q.question, locale)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {aiConfigured() &&
              !interp &&
              !params.actId &&
              !params.within &&
              looksLikeQuestion(params.q) && (
                <AskCard key={`c${params.q}`} q={params.q} />
              )}
            {interp && (
              <section
                aria-label={t("Search.understood")}
                className="border-primary bg-surface-2 flex flex-col gap-2 border-l-4 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
              >
                {(interp.kind === "norm" || interp.kind === "act") &&
                  interp.act && (
                    <>
                      <div className="min-w-0">
                        <p className="text-muted text-sm">
                          {t("Search.understood")}
                        </p>
                        <p className="font-semibold">
                          {titleIn(interp.act)}
                          {interp.article && (
                            <span className="num ml-3 font-normal">
                              {t("Search.article")} {interp.article}
                              {interp.part &&
                                `, ${t("DocSearch.part", { n: interp.part })}`}
                              {interp.point &&
                                `, ${t("DocSearch.point", { n: interp.point })}`}
                            </span>
                          )}
                        </p>
                        {interp.articleTitle && (
                          <p className="text-sm">{interp.articleTitle}</p>
                        )}
                      </div>
                      <Link
                        href={interp.href!}
                        className="bg-primary text-primary-fg shrink-0 rounded-[3px] px-4 py-2 text-center text-sm font-semibold hover:opacity-90"
                      >
                        {interp.kind === "norm"
                          ? t("Search.openArticle")
                          : t("Search.openAct")}
                      </Link>
                    </>
                  )}
                {interp.kind === "missing" && interp.act && (
                  <div>
                    <p className="font-semibold">
                      {t("Search.missingArticle", {
                        act: titleIn(interp.act),
                        article: interp.article ?? "",
                      })}
                    </p>
                    <Link
                      href={`/acts/${interp.act.arlis_id}`}
                      className="text-primary text-sm hover:underline"
                    >
                      {t("Search.openAct")}
                    </Link>
                  </div>
                )}
                {interp.kind === "acts" && interp.acts && (
                  <div className="flex flex-col gap-1">
                    <p className="font-semibold">{t("Search.severalActs")}</p>
                    <ul className="flex flex-col gap-0.5 text-sm">
                      {interp.acts.map((a) => (
                        <li key={a.arlis_id}>
                          <Link
                            href={`/acts/${a.arlis_id}`}
                            className="text-primary hover:underline"
                          >
                            {titleIn(a)}
                          </Link>{" "}
                          <span className="text-muted num">{a.number}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {!interp &&
              !params.actId &&
              aiConfigured() &&
              looksLikeQuestion(params.q) && (
                <AiSearch key={params.q} q={params.q} />
              )}

            {res.acts.length > 0 && (
              <section aria-labelledby="acts-h">
                <h2
                  id="acts-h"
                  className="display border-fg border-b-2 pb-1 text-xl"
                >
                  {t("Search.actsTitle")}
                </h2>
                <ul>
                  {res.acts.slice(0, 5).map((a) => (
                    <ActRow key={a.arlis_id} act={asRow(a)} />
                  ))}
                </ul>
              </section>
            )}

            {/* A bare reference ("ГК 15") is answered by the banner; no empty list under it. */}
            {!(
              res.groups.length === 0 &&
              (interp?.kind === "norm" || interp?.kind === "act")
            ) && (
              <section
                aria-labelledby="norms-h"
                aria-live="polite"
                className="flex flex-col gap-3"
              >
                <div className="border-fg flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 pb-1">
                  <h2 id="norms-h" className="display text-xl">
                    {t("Search.normsTitle")}
                  </h2>
                  <p className="text-muted num text-sm">
                    {t("Search.results", {
                      count: res.totalHits,
                      ms: Math.max(1, Math.round(res.tookMs)),
                    })}
                  </p>
                </div>
                {res.widened && (
                  <p className="bg-surface-2 border-focus border-l-4 px-3 py-2 text-sm">
                    {t("Search.widened")}
                  </p>
                )}
                {res.groups.length === 0 ? (
                  <EmptyState
                    icon={<SearchIcon />}
                    title={t("Search.noResults")}
                  />
                ) : (
                  <ol className="flex flex-col">
                    {res.groups.map((g) => (
                      <li
                        key={g.act.arlis_id}
                        className="border-border border-b py-4"
                      >
                        <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          <Link
                            href={`/acts/${g.act.arlis_id}`}
                            lang={local(g.act).lang}
                            className="hover:text-primary font-semibold hover:underline"
                          >
                            {titleIn(g.act)}
                          </Link>
                          {g.act.number && (
                            <span className="text-muted num text-sm">
                              {g.act.number}
                            </span>
                          )}
                          <span className="text-muted num text-sm">
                            {t("Search.foundIn", { count: g.total })}
                          </span>
                        </div>
                        <ul className="flex flex-col gap-3" lang={g.act.lang}>
                          {g.hits.map((h) => (
                            <li
                              key={h.id}
                              className="sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-x-4"
                            >
                              <Link
                                href={normHref(h.actId, h.anchor, params.q)}
                                className="text-primary num text-sm font-semibold hover:underline sm:pt-0.5 sm:text-right"
                              >
                                {/^\d/.test(h.label)
                                  ? normShort({ article: h.label }, locale as Lang)
                                  : h.label}
                              </Link>
                              <div className="min-w-0">
                                <Link
                                  href={normHref(h.actId, h.anchor, params.q)}
                                  className="font-medium hover:underline"
                                >
                                  <Highlighted segments={h.title} />
                                </Link>
                                {h.snippet.length > 0 && (
                                  <p className="prose-law text-muted mt-0.5 text-[15px] leading-relaxed">
                                    <Highlighted segments={h.snippet} />
                                  </p>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                        {g.total > g.hits.length && !params.actId && (
                          <Link
                            href={`/search?${queryStringOf({ ...params, actId: g.act.arlis_id })}`}
                            className="text-primary mt-3 inline-block text-sm font-medium hover:underline sm:ml-[7.5rem]"
                          >
                            {t("Search.moreInAct", { count: g.total })}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const t = await getTranslations("Search");
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="sr-only">{t("title")}</h1>
      <Suspense
        fallback={
          <div className="flex flex-col gap-6">
            <Skeleton className="h-16 rounded-[4px]" />
            <Skeleton className="h-10" />
            <ActListSkeleton rows={3} />
          </div>
        }
      >
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
