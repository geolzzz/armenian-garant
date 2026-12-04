// One act as a row of the register: the edition date hangs on the left, as in a gazette index.
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { ActListItem, Lang } from "@/lib/data/types";
import { localTitle } from "./titles";
import { ActStatusBadge } from "./badges";
import { formatDate } from "./format";

export default function ActRow({ act }: { act: ActListItem }) {
  const t = useTranslations();
  const format = useFormatter();
  const locale = useLocale();
  const tt = localTitle({ ...act.titles, [act.lang]: act.title }, locale as Lang, act.title);
  const changed = act.edition_valid?.from ?? act.last_change?.date;
  const typeLabel = t.has(`ActType.${act.type}` as never)
    ? t(`ActType.${act.type}` as never)
    : act.type;

  return (
    <li className="border-border border-b">
      <Link
        href={`/acts/${act.arlis_id}`}
        className="group grid grid-cols-1 gap-x-6 gap-y-1 py-4 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]"
      >
        <div className="num text-muted text-sm sm:pt-0.5">
          {changed && (
            <>
              <span className="text-fg font-semibold">
                {formatDate(format, changed)}
              </span>
              <span className="ml-2 text-xs sm:ml-0 sm:block">
                {t("Act.edition")}
              </span>
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h3
            lang={tt.lang}
            className="group-hover:text-primary text-[15px] leading-snug font-semibold group-hover:underline sm:text-base"
          >
            {tt.text}
          </h3>
          {(tt.original || tt.untranslated) && (
            <p className="text-muted text-sm">
              {tt.original && <span lang="hy">{tt.original}</span>}
              {tt.untranslated && <span className="text-xs">{t("Act.titleNoTranslation")}</span>}
            </p>
          )}
          <p className="text-muted num flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
            <span className="text-fg">{typeLabel}</span>
            {act.number && <span>{act.number}</span>}
            {act.dates.adopted && (
              <span>
                {t("Acts.adopted", {
                  date: formatDate(format, act.dates.adopted),
                })}
              </span>
            )}
            {act.articles > 0 && (
              <span>{t("Common.articles", { count: act.articles })}</span>
            )}
          </p>
        </div>
        <div className="sm:pt-0.5">
          <ActStatusBadge status={act.status} />
        </div>
      </Link>
    </li>
  );
}
