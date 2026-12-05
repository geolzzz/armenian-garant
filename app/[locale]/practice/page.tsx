import type { Metadata } from "next";
import { normShort } from "@/lib/cite";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import PageHeader from "@/components/PageHeader";
import { ARTICLE } from "@/components/act/labels";
import { formatDate } from "@/components/format";
import {
  positionLang,
  positionText,
  topicLang,
  topicOf,
} from "@/components/practice/labels";
import { displayCase, localTitle, shortTitle } from "@/components/titles";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import { getTitleIndex, getPracticeActs } from "@/lib/data";
import type { Chamber, Court, Lang } from "@/lib/data/types";
import { searchPractice } from "@/lib/practice-search";

type Props = PageProps<"/[locale]/practice">;
const COURTS: Court[] = ["cassation", "constitutional"];
// The civil and administrative chamber worked until 2022; then civil and administrative chambers.
const CHAMBERS: Chamber[] = [
  "civil_admin",
  "civil",
  "administrative",
  "criminal",
  "anticorruption",
];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Practice");
  return { title: t("title") };
}

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v) ?? "";

async function Body({ searchParams }: { searchParams: Props["searchParams"] }) {
  const sp = await searchParams;
  const q = one(sp.q);
  const court = COURTS.find((c) => c === one(sp.court));
  const chamber = CHAMBERS.find((c) => c === one(sp.chamber));
  const year = /^\d{4}$/.test(one(sp.year)) ? one(sp.year) : undefined;
  const act = /^\d+$/.test(one(sp.act)) ? Number(one(sp.act)) : undefined;
  const article = one(sp.article).trim() || undefined;
  const withPositions = one(sp.pos) === "1";
  const page = Number(one(sp.page)) || 1;
  const [t, format, locale, res, acts] = await Promise.all([
    getTranslations("Practice"),
    getFormatter(),
    getLocale(),
    searchPractice({
      q,
      court,
      chamber,
      year,
      act,
      article,
      withPositions,
      page,
    }),
    getPracticeActs(),
  ]);
  const tix = await getTitleIndex();
  // In the interface language where a translation of the act exists (B1).
  const nameOf = (id: number | null | undefined, hy: string) =>
    localTitle({ ...(id ? tix.titles[String(id)] : {}), hy }, locale as Lang, hy);
  const actOptions = Object.values(acts)
    .filter((a) => a.act_id)
    .sort((a, b) => (a.title ?? "").localeCompare(b.title ?? ""));
  const actTitle = (id: number) =>
    shortTitle(
      nameOf(id, Object.values(acts).find((a) => a.act_id === id)?.title ?? String(id)).text,
    );
  const art = ARTICLE[locale as Lang];

  // Links keep the other filters.
  const href = (patch: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const cur: Record<string, string | undefined> = {
      q: q || undefined,
      court,
      chamber,
      year,
      act: act ? String(act) : undefined,
      article,
      pos: withPositions ? "1" : undefined,
    };
    for (const [k, v] of Object.entries({ ...cur, ...patch }))
      if (v) u.set(k, v);
    const s = u.toString();
    return s ? `/practice?${s}` : "/practice";
  };
  const total = Object.values(res.counts.court).reduce((a, b) => a + b, 0);

  return (
    <div className="flex flex-col gap-5">
      <form
        role="search"
        action=""
        className="border-fg grid gap-3 border-t-2 pt-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
      >
        <label className="flex flex-col gap-1 text-sm sm:col-span-2 lg:col-span-1">
          <span className="text-muted">{t("query")}</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={t("queryPlaceholder")}
            className="border-border-strong bg-surface h-10 rounded-[3px] border px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">{t("act")}</span>
          <select
            name="act"
            defaultValue={act ? String(act) : ""}
            className="border-border-strong bg-surface h-10 rounded-[3px] border px-2"
          >
            <option value="">{t("anyAct")}</option>
            {actOptions.map((a) => (
              <option key={a.act_id} value={a.act_id!} lang={nameOf(a.act_id, a.title ?? "").lang}>
                {shortTitle(nameOf(a.act_id, a.title ?? "").text)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">{t("article")}</span>
          <input
            name="article"
            inputMode="decimal"
            defaultValue={article ?? ""}
            placeholder="15"
            className="border-border-strong bg-surface num h-10 rounded-[3px] border px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">{t("year")}</span>
          <select
            name="year"
            defaultValue={year ?? ""}
            className="border-border-strong bg-surface num h-10 rounded-[3px] border px-2"
          >
            <option value="">{t("anyYear")}</option>
            {res.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {court && <input type="hidden" name="court" value={court} />}
        {chamber && <input type="hidden" name="chamber" value={chamber} />}
        <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
          <input
            type="checkbox"
            name="pos"
            value="1"
            defaultChecked={withPositions}
            className="size-4"
          />
          {t("withPositions")}
        </label>
        <button
          type="submit"
          className="bg-primary text-primary-fg hover:bg-primary-hover h-10 rounded-[3px] px-5 font-semibold"
        >
          {t("find")}
        </button>
      </form>

      <div className="flex flex-col gap-2 text-sm">
        <nav aria-label={t("court")} className="flex flex-wrap gap-1.5">
          {[undefined, ...COURTS].map((c) => (
            <Link
              key={c ?? "all"}
              href={href({
                court: c,
                chamber: c === "constitutional" ? undefined : chamber,
                page: undefined,
              })}
              aria-current={court === c ? "page" : undefined}
              className={cn(
                "rounded-[3px] border px-2.5 py-1",
                court === c
                  ? "bg-primary text-primary-fg border-primary font-medium"
                  : "border-border-strong hover:border-fg",
              )}
            >
              {c ? t(`court_${c}`) : t("allCourts")}{" "}
              <span className="num opacity-80">
                ({c ? (res.counts.court[c] ?? 0) : total})
              </span>
            </Link>
          ))}
        </nav>
        {court !== "constitutional" && (
          <nav aria-label={t("chamber")} className="flex flex-wrap gap-1.5">
            {[undefined, ...CHAMBERS]
              .filter((c) => !c || res.counts.chamber[c])
              .map((c) => (
                <Link
                  key={c ?? "all"}
                  href={href({ chamber: c, page: undefined })}
                  aria-current={chamber === c ? "page" : undefined}
                  className={cn(
                    "rounded-[3px] px-2 py-0.5",
                    chamber === c
                      ? "bg-primary-soft text-fg font-medium"
                      : "text-muted hover:text-fg",
                  )}
                >
                  {c ? t(`chamber_${c}`) : t("allChambers")}
                  {c && (
                    <span className="num"> ({res.counts.chamber[c] ?? 0})</span>
                  )}
                </Link>
              ))}
          </nav>
        )}
      </div>

      <p className="text-muted num text-sm" aria-live="polite">
        {t("found", { count: res.total })}
        {res.norm && (
          <>
            {" · "}
            {t("normRecognised", {
              norm: `${actTitle(res.norm.act)}${res.norm.article ? `, ${normShort({ article: res.norm.article }, locale as Lang)}` : ""}`,
            })}
          </>
        )}
      </p>

      {res.items.length === 0 ? (
        <p className="py-4">{t("nothing")}</p>
      ) : (
        <ol className="border-border border-t">
          {res.items.map((d) => {
            const topic = topicOf(d, locale);
            return (
              <li
                key={d.id}
                className="border-border flex flex-col gap-1 border-b py-3"
              >
                <span className="num text-muted text-[13px]">
                  {[
                    t(`court_${d.court}`),
                    d.chamber && t(`chamber_${d.chamber}`),
                    formatDate(format, d.date),
                    d.case_number,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  {d.outcome && d.outcome !== "other" && (
                    <> · {t(`outcome_${d.outcome}`)}</>
                  )}
                </span>
                {/* B5: the one-line topic in the reader's language, marked as machine-made; the
                    court's own title (Constitutional Court) when there is no topic */}
                <Link
                  href={`/practice/${d.id}`}
                  lang={topic ? topicLang(d, locale) : "hy"}
                  className="hover:text-primary line-clamp-2 leading-snug font-medium hover:underline"
                >
                  {topic ??
                    (d.title ? displayCase(d.title, "hy") : null) ??
                    d.subject ??
                    t("untitled", { number: d.case_number ?? d.id })}
                </Link>
                {topic && d.topic_auto && (
                  <span className="text-muted text-xs" data-topic-auto={d.topic_auto}>
                    {t(d.topic_auto === "norm" ? "topicNorm" : "topicAuto")}
                  </span>
                )}
                {d.legal[0] && (
                  <p
                    lang={positionLang(locale)}
                    className="border-primary line-clamp-3 border-l-2 pl-2 text-sm leading-snug"
                  >
                    {positionText(d.legal[0], locale)}
                  </p>
                )}
                {d.legal.length > 0 && (
                  <span className="text-muted text-xs">
                    {t("positionsCount", { count: d.legal.length })} ·{" "}
                    {t("aiShort")}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {res.pages > 1 && (
        <nav
          aria-label={t("pages")}
          className="num flex flex-wrap items-center gap-3 text-sm"
        >
          {res.page > 1 && (
            <Link
              href={href({ page: String(res.page - 1) })}
              className="text-primary hover:underline"
            >
              ← {t("prev")}
            </Link>
          )}
          <span className="text-muted">
            {t("pageOf", { page: res.page, pages: res.pages })}
          </span>
          {res.page < res.pages && (
            <Link
              href={href({ page: String(res.page + 1) })}
              className="text-primary hover:underline"
            >
              {t("next")} →
            </Link>
          )}
        </nav>
      )}
      <p className="text-muted text-xs">{t("privacyNote")}</p>
    </div>
  );
}

export default async function PracticePage(props: Props) {
  const t = await getTranslations("Practice");
  return (
    <div className="mx-auto flex max-w-4xl flex-col">
      <PageHeader title={t("title")} lead={t("lead")} />
      <Suspense fallback={<ActListSkeleton />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
