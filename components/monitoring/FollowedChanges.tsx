"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useFollows } from "@/lib/client/follows";
import { followsAny, matchOf, type Lang } from "@/lib/monitoring/match";
import { formatDate } from "../format";
import type { FeedRow } from "./MonitorFeed";

const SHOWN = 5;

/** Home page: the newest changes that the reader's subscriptions catch; nothing without any. */
export default function FollowedChanges({ rows }: { rows: FeedRow[] }) {
  const t = useTranslations("Monitor");
  const lang = useLocale() as Lang;
  const follows = useFollows();
  if (!followsAny(follows)) return null;
  const mine = rows
    .filter((r) => matchOf(r, follows))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, SHOWN);
  return (
    <section aria-labelledby="followed" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="followed" className="display text-[24px]">
          {t("homeTitle")}
        </h2>
        <Link
          href="/changes?view=monitor"
          className="text-primary text-sm hover:underline"
        >
          {t("homeAll")}
        </Link>
      </div>
      {mine.length === 0 ? (
        <p className="text-muted">{t("homeEmpty")}</p>
      ) : (
        <ol className="border-fg border-t-2">
          {mine.map((r) => (
            <li
              key={r.id}
              className="border-border grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 border-b py-2.5"
            >
              <span className="num text-muted">{formatDate(lang, r.date)}</span>
              <span className="flex min-w-0 flex-col">
                <span className="text-changed text-[13px] font-semibold">
                  {t(`kind_${r.kind}`)}
                </span>
                <Link
                  href={r.href}
                  className="hover:text-primary font-medium hover:underline"
                >
                  {r.label}
                </Link>
                {r.kind !== "decision" && (r.articles?.length ?? 0) > 0 && (
                  <span className="text-muted num text-[13px]">
                    {t("articles")}:{" "}
                    {r
                      .articles!.slice(0, 8)
                      .map((a) => a.number)
                      .join(", ")}
                    {r.articles!.length > 8 ? "…" : ""}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
