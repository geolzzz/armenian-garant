import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import PageHeader from "@/components/PageHeader";
import { ARTICLE } from "@/components/act/labels";
import { formatDate } from "@/components/format";
import { shortTitle } from "@/components/titles";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import MonitorFeed from "@/components/monitoring/MonitorFeed";
import { monitorRows } from "@/components/monitoring/rows";
import FollowButton from "@/components/monitoring/FollowButton";
import ExplainedFeed from "@/components/changes/ExplainedFeed";
import { getActList, getChanges, getExplained, getExplainedIndex } from "@/lib/data";
import type { ChangeItem, ChangeKind, ExplainedChange, Lang } from "@/lib/data/types";

type Props = PageProps<"/[locale]/changes">;
const KINDS: ChangeKind[] = ["in_force", "lost_force", "amended"];
const PERIODS = ["7", "30", "all"] as const;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function daysBefore(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Step 18: changes of the codes explained in plain words. */
async function Explained() {
  const rows = await getExplainedIndex();
  const cards = Object.fromEntries(
    (await Promise.all(rows.filter((r) => r.explained).map((r) => getExplained(r.id))))
      .filter((c): c is ExplainedChange => !!c)
      .map((c) => [c.id, c]),
  );
  return <ExplainedFeed rows={rows} cards={cards} />;
}

/** Step 14: the newest run of change detection, by sphere and period. */
async function Monitor({
  sphere,
  period,
}: {
  sphere?: string;
  period: string;
}) {
  const [t, locale] = await Promise.all([
    getTranslations("Monitor"),
    getLocale(),
  ]);
  const lang = locale as Lang;
  const { run, rows: all, spheres, names } = await monitorRows(lang);
  const since =
    period === "all" || !run.to ? "" : daysBefore(run.to, Number(period));
  const current = spheres.find((s) => s.id === sphere);
  const rows = all.filter(
    (it) => (!current || it.spheres.includes(current.id)) && it.date >= since,
  );
  const chip = (active: boolean) =>
    cn(
      "border px-2 py-0.5 text-[13px]",
      active
        ? "border-primary bg-primary-soft font-semibold"
        : "border-border hover:border-primary",
    );
  const href = (s?: string, p = period) =>
    `/changes?view=monitor${s ? `&sphere=${s}` : ""}${p !== "30" ? `&days=${p}` : ""}`;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted text-sm">
        {t("lead", {
          from: run.from ? formatDate(locale, run.from) : "—",
          to: run.to ? formatDate(locale, run.to) : "—",
        })}
      </p>
      <nav aria-label={t("spheres")} className="flex flex-wrap gap-1.5">
        <Link
          href={href(undefined)}
          scroll={false}
          className={chip(!current)}
          aria-current={!current ? "page" : undefined}
        >
          {t("allSpheres")}
        </Link>
        {spheres.map((s) => (
          <Link
            key={s.id}
            href={href(s.id)}
            scroll={false}
            className={chip(current?.id === s.id)}
            aria-current={current?.id === s.id ? "page" : undefined}
          >
            {s.title[lang]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-muted">{t("period")}:</span>
        {PERIODS.map((p) => (
          <Link
            key={p}
            href={href(current?.id, p)}
            scroll={false}
            aria-current={p === period ? "page" : undefined}
            className={
              p === period ? "font-semibold" : "text-primary hover:underline"
            }
          >
            {t(p === "all" ? "daysAll" : `days${p}`)}
          </Link>
        ))}
        {current && (
          <FollowButton
            kind="spheres"
            value={current.id}
            name={current.title[lang]}
            className="ml-auto"
          />
        )}
      </div>
      <MonitorFeed rows={rows} spheres={names} />
      <p className="text-muted text-xs">{t("spheresNote")}</p>
    </div>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Changes");
  return { title: t("title") };
}

async function Body({ searchParams }: { searchParams: Props["searchParams"] }) {
  const sp = await searchParams;
  const explained = one(sp.view) === "explained";
  const monitor = !explained && (one(sp.view) === "monitor" || (!sp.kind && !sp.view));
  const kind = KINDS.find((k) => k === sp.kind) ?? "in_force";
  const [t, tm, locale, feed, list] = await Promise.all([
    getTranslations("Changes"),
    getTranslations("Monitor"),
    getLocale(),
    getChanges(),
    getActList({ limit: 1000 }),
  ]);
  const byBase = new Map(list.items.map((a) => [a.base_id ?? a.arlis_id, a]));
  const titleOf = (c: ChangeItem) => {
    const a = byBase.get(c.base_id ?? c.act_id);
    return shortTitle(a?.titles[locale as Lang] ?? c.title);
  };

  // One group per act, date and changing act; articles of the group listed inside.
  const groups = new Map<string, { head: ChangeItem; articles: string[] }>();
  for (const c of feed.items.filter((x) => x.kind === kind)) {
    const k = `${c.date}|${c.act_id}|${c.changing_act ?? ""}`;
    const g = groups.get(k) ?? { head: c, articles: [] };
    if (c.article) g.articles.push(c.article);
    groups.set(k, g);
  }
  const count = (k: ChangeKind) =>
    new Set(
      feed.items
        .filter((x) => x.kind === k)
        .map((x) => `${x.date}|${x.act_id}|${x.changing_act ?? ""}`),
    ).size;
  const art = ARTICLE[locale as Lang];

  return (
    <div className="flex flex-col gap-4">
      <nav
        aria-label={t("title")}
        className="border-fg flex flex-wrap border-b-2"
      >
        <Link
          href="/changes?view=monitor"
          scroll={false}
          aria-current={monitor ? "page" : undefined}
          className={cn(
            "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
            monitor
              ? "border-primary font-semibold"
              : "text-muted hover:text-fg border-transparent",
          )}
        >
          {tm("tab")}
        </Link>
        <Link
          href="/changes?view=explained"
          scroll={false}
          aria-current={explained ? "page" : undefined}
          className={cn(
            "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
            explained
              ? "border-primary font-semibold"
              : "text-muted hover:text-fg border-transparent",
          )}
        >
          {t("tab_explained")}
        </Link>
        {KINDS.map((k) => (
          <Link
            key={k}
            href={`/changes?kind=${k}`}
            scroll={false}
            aria-current={!monitor && !explained && k === kind ? "page" : undefined}
            className={cn(
              "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
              !monitor && !explained && k === kind
                ? "border-primary font-semibold"
                : "text-muted hover:text-fg border-transparent",
            )}
          >
            {t(`tab_${k}`)} <span className="num">({count(k)})</span>
          </Link>
        ))}
      </nav>
      {explained ? (
        <Explained />
      ) : monitor ? (
        <Monitor
          sphere={one(sp.sphere)}
          period={PERIODS.find((p) => p === one(sp.days)) ?? "30"}
        />
      ) : (
        <>
          <p className="text-muted text-sm">
            {t(`lead_${kind}`, {
              date: feed.data_date ? formatDate(locale, feed.data_date) : "—",
              days: feed.window_days,
            })}
          </p>
          {groups.size === 0 ? (
            <p className="py-4">{t("none")}</p>
          ) : (
            <ol>
              {[...groups.values()].map(({ head: c, articles }) => (
                <li
                  key={`${c.date}-${c.act_id}-${c.changing_act}`}
                  className="border-border grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 border-b py-3"
                >
                  <span className="num display text-lg leading-tight">
                    {formatDate(locale, c.date)}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link
                      href={`/acts/${c.act_id}`}
                      className="hover:text-primary font-medium hover:underline"
                    >
                      {titleOf(c)}
                    </Link>
                    {c.changing_act && (
                      <span className="text-muted num text-[13px]">
                        {t("by", {
                          act: c.changing_act.replace(/^[\d.]+,\s*/, ""),
                        })}
                      </span>
                    )}
                    {articles.length > 0 && (
                      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                        {articles.slice(0, 40).map((n) => (
                          <Link
                            key={n}
                            href={`/acts/${c.act_id}#art-${n}`}
                            className="text-primary num hover:underline"
                          >
                            {art} {n}
                          </Link>
                        ))}
                        {articles.length > 40 && (
                          <span className="text-muted">
                            {t("more", { n: articles.length - 40 })}
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p className="text-muted text-xs">{t("source")}</p>
        </>
      )}
    </div>
  );
}

export default async function ChangesPage(props: Props) {
  const t = await getTranslations("Changes");
  return (
    <div className="mx-auto flex max-w-4xl flex-col">
      <PageHeader title={t("title")} lead={t("lead")} />
      <Suspense fallback={<ActListSkeleton />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
