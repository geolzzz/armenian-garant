import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { formatDate } from "@/components/format";
import SearchBox from "@/components/SearchBox";
import { shortTitle } from "@/components/titles";
import { buttonClass } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { getActList } from "@/lib/data";
import type { ActListItem } from "@/lib/data/types";

const CODE_TYPES = new Set(["constitution", "code"]);
const DAY = 86_400_000;

export default async function HomePage() {
  const [t, format, locale] = await Promise.all([
    getTranslations(),
    getFormatter(),
    getLocale(),
  ]);
  const [all, recent, ru, en] = await Promise.all([
    getActList({ limit: 1000, sort: "title" }),
    getActList({ limit: 7, sort: "changed_desc" }),
    getActList({ lang: "ru", limit: 0 }),
    getActList({ lang: "en", limit: 0 }),
  ]);

  const dataDate = all.items
    .reduce((m, a) => (a.fetched_at > m ? a.fetched_at : m), "")
    .slice(0, 10);
  const changedAt = (a: ActListItem) =>
    a.edition_valid?.from ?? a.last_change?.date ?? null;
  // "Recently changed" is measured from the data date, so the page does not depend on today's clock.
  const fresh = (a: ActListItem) => {
    const d = changedAt(a);
    return !!d && Math.abs(Date.parse(dataDate) - Date.parse(d)) <= 30 * DAY;
  };
  const titleIn = (a: ActListItem) =>
    a.type === "constitution"
      ? t("ActType.constitution")
      : shortTitle(a.titles[locale] ?? a.title);

  // A pile of code books lying flat: spine length follows the number of articles, the largest at the bottom.
  const codes = all.items
    .filter((a) => CODE_TYPES.has(a.type))
    .sort((a, b) => a.articles - b.articles);
  const maxArticles = Math.max(1, ...codes.map((a) => a.articles));

  const examples = [t("Home.example1"), t("Home.example2"), t("Home.example3")];
  const figures: [string, string][] = [
    [String(all.total), t("Home.figActs")],
    [String(ru.total + en.total), t("Home.figTranslations")],
    [formatDate(format, dataDate), t("Home.figDate")],
  ];

  return (
    <div className="flex flex-col gap-14 sm:gap-20">
      {/* First screen: search on the left, the register of changes on the right. */}
      <section className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
        <div className="flex flex-col gap-6 lg:pt-4">
          <h1 className="display text-[38px] text-balance sm:text-[52px]">
            {t("Home.title")}
          </h1>
          <p className="text-muted max-w-[56ch] text-base sm:text-lg">
            {t("Home.lead")}
          </p>
          <SearchBox size="lg" />
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span className="text-muted">{t("Home.examples")}</span>
            {examples.map((q) => (
              <Link
                key={q}
                href={`/search?q=${encodeURIComponent(q)}`}
                className="text-primary underline decoration-1 underline-offset-4 hover:decoration-2"
              >
                {q}
              </Link>
            ))}
          </p>
          <dl className="border-border mt-2 grid grid-cols-3 border-t pt-4">
            {figures.map(([v, k]) => (
              <div key={k} className="flex flex-col gap-0.5">
                <dd className="display num order-first text-2xl sm:text-3xl">
                  {v}
                </dd>
                <dt className="text-muted text-sm">{k}</dt>
              </div>
            ))}
          </dl>
        </div>

        <section aria-labelledby="recent" className="flex flex-col">
          <div className="border-fg flex items-baseline justify-between gap-4 border-b-2 pb-2">
            <h2 id="recent" className="display text-2xl">
              {t("Home.recentTitle")}
            </h2>
            <Link
              href="/acts?sort=changed_desc"
              className="text-primary shrink-0 text-sm hover:underline"
            >
              {t("Home.recentAll")}
            </Link>
          </div>
          <ol>
            {recent.items.map((a) => {
              const d = changedAt(a);
              const change = a.last_change?.changing_act
                ?.replace(/^[\d.]+,\s*/, "")
                .replace(/,$/, "");
              return (
                <li key={a.arlis_id} className="border-border border-b">
                  <Link
                    href={`/acts/${a.arlis_id}`}
                    className="group grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-4 py-3"
                  >
                    <span className="num leading-none">
                      <span className="display block text-[22px]">
                        {d ? formatDate(format, d).slice(0, 5) : ""}
                      </span>
                      <span className="text-muted text-xs">
                        {d?.slice(0, 4)}
                      </span>
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="group-hover:text-primary leading-snug font-medium group-hover:underline">
                        {titleIn(a)}
                      </span>
                      {change && (
                        <span className="text-muted num text-[13px]">
                          {t("Home.changedBy", { act: change })}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      </section>

      {/* Codes as a pile of books */}
      <section aria-labelledby="codes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="codes" className="display text-[28px] sm:text-[34px]">
            {t("Home.codesTitle")}
          </h2>
          <p className="text-muted text-sm">{t("Home.codesLegend")}</p>
        </div>
        <ul className="flex flex-col gap-[3px]">
          {codes.map((a, i) => {
            const ratio = a.articles / maxArticles;
            return (
              <li key={a.arlis_id}>
                <Link
                  href={`/acts/${a.arlis_id}`}
                  style={{ "--w": ratio } as React.CSSProperties}
                  className={[
                    "group relative flex min-h-11 w-[calc(72%+28%*var(--w))] items-center gap-3 rounded-r-[3px] border-l-[6px] border-[var(--primary)] py-2 pr-3 pl-4 sm:w-[calc(34%+66%*var(--w))]",
                    i % 2
                      ? "bg-[color-mix(in_srgb,var(--primary)_9%,var(--bg))]"
                      : "bg-[color-mix(in_srgb,var(--primary)_15%,var(--bg))]",
                    "hover:bg-[color-mix(in_srgb,var(--primary)_24%,var(--bg))]",
                  ].join(" ")}
                >
                  {fresh(a) && (
                    <span
                      title={t("Home.freshTab")}
                      className="absolute top-0 -left-[6px] h-full w-[6px] bg-[var(--accent)]"
                    />
                  )}
                  <span className="min-w-0 flex-1 leading-tight font-semibold [overflow-wrap:anywhere] hyphens-auto">
                    {titleIn(a)}
                  </span>
                  <span className="text-muted num hidden shrink-0 text-xs sm:inline">
                    {a.number}
                  </span>
                  <span className="num shrink-0 text-sm font-semibold">
                    {a.articles}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="text-muted flex items-center gap-2 text-sm">
          <span
            aria-hidden
            className="inline-block h-3 w-[6px] bg-[var(--accent)]"
          />
          {t("Home.freshTab")}
        </p>
      </section>

      {/* Editorial answers and the AI lawyer */}
      <section className="border-fg grid grid-cols-1 border-t-2 md:grid-cols-2">
        <div className="border-border flex flex-col gap-3 py-6 md:border-r md:pr-10">
          <h2 className="display text-2xl">{t("Home.faqTitle")}</h2>
          <p className="text-muted max-w-[52ch]">{t("Home.faqLead")}</p>
          <p className="text-sm">{t("Home.faqEmpty")}</p>
          <Link
            href="/faq"
            className={buttonClass("secondary", "md", "self-start")}
          >
            {t("Home.faqGo")}
          </Link>
        </div>
        <div className="border-border flex flex-col gap-3 border-t py-6 md:border-t-0 md:pl-10">
          <h2 className="display text-2xl">{t("Home.askTitle")}</h2>
          <p className="text-muted max-w-[52ch]">{t("Home.askLead")}</p>
          <Link
            href="/ask"
            className={buttonClass("primary", "md", "self-start")}
          >
            {t("Home.askGo")}
          </Link>
        </div>
      </section>
    </div>
  );
}
