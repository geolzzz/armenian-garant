import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import ActRow from "@/components/ActRow";
import { formatDate } from "@/components/format";
import SearchBox from "@/components/SearchBox";
import { shortTitle } from "@/components/titles";
import Card from "@/components/ui/Card";
import {
  ArrowRightIcon,
  BookIcon,
  ChatIcon,
  SparkIcon,
} from "@/components/ui/icons";
import { buttonClass } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { getActList } from "@/lib/data";
import type { ActListItem } from "@/lib/data/types";

const CODE_TYPES = new Set(["constitution", "code"]);

export default async function HomePage() {
  const [t, format, locale] = await Promise.all([
    getTranslations(),
    getFormatter(),
    getLocale(),
  ]);
  const [all, recent, ru, en] = await Promise.all([
    getActList({ limit: 1000, sort: "title" }),
    getActList({ limit: 6, sort: "changed_desc" }),
    getActList({ lang: "ru", limit: 0 }),
    getActList({ lang: "en", limit: 0 }),
  ]);

  const codes = all.items
    .filter((a) => CODE_TYPES.has(a.type))
    .sort((a, b) =>
      a.type === "constitution" ? -1 : b.type === "constitution" ? 1 : 0,
    );
  const dataDate = all.items
    .reduce((m, a) => (a.fetched_at > m ? a.fetched_at : m), "")
    .slice(0, 10);
  const tileTitle = (a: ActListItem) =>
    a.type === "constitution"
      ? t("ActType.constitution")
      : shortTitle(a.titles[locale] ?? a.title);

  const examples = [t("Home.example1"), t("Home.example2"), t("Home.example3")];

  return (
    <div className="flex flex-col gap-12 sm:gap-16">
      {/* Hero */}
      <section className="relative -mx-4 -mt-6 overflow-hidden px-4 pt-10 pb-8 sm:-mt-10 sm:pt-16 sm:pb-12">
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 left-1/2 -z-10 h-full w-screen -translate-x-1/2 bg-[radial-gradient(60rem_24rem_at_50%_-4rem,var(--primary-soft),transparent)]"
        />
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            {t("Site.tagline")}
          </p>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
            {t("Home.title")}
          </h1>
          <p className="text-muted max-w-2xl text-base text-balance sm:text-lg">
            {t("Home.lead")}
          </p>
          <SearchBox size="lg" className="mt-2 w-full" />
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="text-muted">{t("Home.examples")}</span>
            {examples.map((q) => (
              <Link
                key={q}
                href={`/search?q=${encodeURIComponent(q)}`}
                className="border-border bg-surface hover:border-primary/60 hover:text-primary rounded-full border px-3 py-1"
              >
                {q}
              </Link>
            ))}
          </div>
          <p className="text-muted text-xs">
            {t("Home.stats", {
              acts: all.total,
              translations: ru.total + en.total,
              date: formatDate(format, dataDate),
            })}
          </p>
        </div>
      </section>

      {/* Codes */}
      <section aria-labelledby="codes" className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-4">
          <h2
            id="codes"
            className="font-serif text-xl font-semibold sm:text-2xl"
          >
            {t("Home.codesTitle")}
          </h2>
          <Link
            href="/acts"
            className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
          >
            {t("Home.codesAll")} <ArrowRightIcon className="size-4" />
          </Link>
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {codes.map((a) => (
            <li key={a.arlis_id}>
              <Link
                href={`/acts/${a.arlis_id}`}
                className="group border-border bg-surface hover:border-primary/60 flex h-full items-start gap-3 rounded-xl border p-4 transition-colors"
              >
                <span className="bg-primary-soft text-primary mt-0.5 rounded-lg p-2">
                  <BookIcon className="size-[18px]" />
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="group-hover:text-primary leading-snug font-medium">
                    {tileTitle(a)}
                  </span>
                  <span className="text-muted text-xs">
                    {[a.number, t("Common.articles", { count: a.articles })]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-3">
        {/* Recent changes */}
        <section
          aria-labelledby="recent"
          className="flex flex-col gap-4 lg:col-span-2"
        >
          <div className="flex items-end justify-between gap-4">
            <h2
              id="recent"
              className="font-serif text-xl font-semibold sm:text-2xl"
            >
              {t("Home.recentTitle")}
            </h2>
            <Link
              href="/acts?sort=changed_desc"
              className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              {t("Home.recentAll")} <ArrowRightIcon className="size-4" />
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {recent.items.map((a) => (
              <ActRow key={a.arlis_id} act={a} />
            ))}
          </ul>
        </section>

        <aside className="flex flex-col gap-4">
          {/* Editorial answers */}
          <Card className="flex flex-col gap-3 p-5">
            <div className="flex items-center gap-2">
              <span className="bg-accent-soft text-accent rounded-lg p-2">
                <ChatIcon className="size-[18px]" />
              </span>
              <h2 className="font-serif text-lg font-semibold">
                {t("Home.faqTitle")}
              </h2>
            </div>
            <p className="text-muted text-sm">{t("Home.faqLead")}</p>
            <p className="border-border-strong text-muted rounded-lg border border-dashed px-3 py-4 text-center text-sm">
              {t("Home.faqEmpty")}
            </p>
            <Link
              href="/faq"
              className={buttonClass("secondary", "sm", "self-start")}
            >
              {t("Home.faqGo")}
            </Link>
          </Card>
          {/* AI lawyer */}
          <div className="bg-primary text-primary-fg shadow-card flex flex-col gap-3 rounded-xl p-5">
            <div className="flex items-center gap-2">
              <SparkIcon className="size-5" />
              <h2 className="font-serif text-lg font-semibold">
                {t("Home.askTitle")}
              </h2>
            </div>
            <p className="text-sm opacity-85">{t("Home.askLead")}</p>
            <Link
              href="/ask"
              className="bg-primary-fg text-primary inline-flex h-8 items-center gap-1.5 self-start rounded-lg px-3 text-sm font-medium"
            >
              {t("Nav.ask")} <ArrowRightIcon className="size-4" />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
