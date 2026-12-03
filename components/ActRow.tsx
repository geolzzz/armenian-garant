// One act in a list. No client hooks beyond next-intl, so it renders on server and client.
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { ActListItem } from "@/lib/data/types";
import { ActStatusBadge, ActTypeBadge } from "./badges";
import { formatDate } from "./format";

export default function ActRow({ act }: { act: ActListItem }) {
  const t = useTranslations();
  const format = useFormatter();
  const locale = useLocale();
  const translated = locale !== act.lang ? act.titles[locale] : undefined;
  const changed = act.edition_valid?.from ?? act.last_change?.date;

  return (
    <li>
      <Link
        href={`/acts/${act.arlis_id}`}
        className="group border-border bg-surface hover:border-primary/60 flex flex-col gap-2 rounded-xl border p-4 transition-colors sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <ActTypeBadge type={act.type} />
          <ActStatusBadge status={act.status} />
          {act.number && (
            <span className="text-muted text-xs">{act.number}</span>
          )}
        </div>
        <h3
          lang={act.lang}
          className="group-hover:text-primary font-serif text-base leading-snug font-semibold sm:text-lg"
        >
          {act.title}
        </h3>
        {translated && (
          <p lang={locale} className="text-muted -mt-1 text-sm">
            {translated}
          </p>
        )}
        <div className="text-muted flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {act.dates.adopted && (
            <span>
              {t("Acts.adopted", {
                date: formatDate(format, act.dates.adopted),
              })}
            </span>
          )}
          {changed && (
            <span>
              {t("Home.editionFrom", { date: formatDate(format, changed) })}
            </span>
          )}
          {act.articles > 0 && (
            <span>{t("Common.articles", { count: act.articles })}</span>
          )}
        </div>
      </Link>
    </li>
  );
}
