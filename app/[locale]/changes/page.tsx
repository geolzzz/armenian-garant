import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import PageHeader from "@/components/PageHeader";
import { ARTICLE } from "@/components/act/labels";
import { formatDate } from "@/components/format";
import { shortTitle } from "@/components/titles";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import { getActList, getChanges } from "@/lib/data";
import type { ChangeItem, ChangeKind, Lang } from "@/lib/data/types";

type Props = PageProps<"/[locale]/changes">;
const KINDS: ChangeKind[] = ["in_force", "lost_force", "amended"];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Changes");
  return { title: t("title") };
}

async function Body({ searchParams }: { searchParams: Props["searchParams"] }) {
  const sp = await searchParams;
  const kind = KINDS.find((k) => k === sp.kind) ?? "in_force";
  const [t, format, locale, feed, list] = await Promise.all([
    getTranslations("Changes"),
    getFormatter(),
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
        {KINDS.map((k) => (
          <Link
            key={k}
            href={`/changes?kind=${k}`}
            scroll={false}
            aria-current={k === kind ? "page" : undefined}
            className={cn(
              "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
              k === kind
                ? "border-primary font-semibold"
                : "text-muted hover:text-fg border-transparent",
            )}
          >
            {t(`tab_${k}`)} <span className="num">({count(k)})</span>
          </Link>
        ))}
      </nav>
      <p className="text-muted text-sm">
        {t(`lead_${kind}`, {
          date: feed.data_date ? formatDate(format, feed.data_date) : "—",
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
                {formatDate(format, c.date)}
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
