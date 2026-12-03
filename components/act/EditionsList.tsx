import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Act } from "@/lib/data/types";
import { formatDate } from "../format";
import { cn } from "../ui/cn";

const ARLIS = "https://www.arlis.am/hy/acts/";

/**
 * Editions of an act by year, newest first: the date and act of each change and a link to the
 * consolidated text of that edition (the current one is this card, the others are on ARLIS until
 * the edition history of step 08).
 */
export default async function EditionsList({
  act,
  compact,
}: {
  act: Act;
  compact?: boolean;
}) {
  const t = await getTranslations("Act");
  const format = await getFormatter();
  const list = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => b.date!.localeCompare(a.date!));
  if (!list.length)
    return (
      <p className="text-muted px-2 py-3 text-[13px]">{t("editionsNone")}</p>
    );
  const years = new Map<string, typeof list>();
  for (const e of list) {
    const y = e.date!.slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), e]);
  }
  return (
    <div className={cn("flex flex-col", compact ? "gap-3" : "gap-5")}>
      {[...years].map(([year, items]) => (
        <section key={year} aria-label={year}>
          <h3 className="border-border num border-b px-2 pb-1 text-sm font-semibold">
            {year}
          </h3>
          <ul className="flex flex-col">
            {items.map((e, i) => {
              const current = e.current || e.consolidated_id === act.arlis_id;
              const num = e.changing_act
                ?.replace(/^[\d.]+,\s*/, "")
                .replace(/,$/, "");
              return (
                <li
                  key={`${e.date}-${i}`}
                  className={cn(
                    "border-border flex flex-col gap-0.5 border-b px-2 py-1.5 text-[13px]",
                    current && "bg-primary-soft",
                  )}
                >
                  <span className="num flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">
                      {formatDate(format, e.date)}
                    </span>
                    {num &&
                      (e.changing_act_id ? (
                        <a
                          href={`${ARLIS}${e.changing_act_id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t("onArlis")}
                          className="text-primary decoration-dotted hover:underline"
                        >
                          {num}
                        </a>
                      ) : (
                        <span>{num}</span>
                      ))}
                  </span>
                  {current ? (
                    <span className="text-primary text-xs font-semibold">
                      {t("editionThis")}
                    </span>
                  ) : e.consolidated_id ? (
                    <a
                      href={`${ARLIS}${e.consolidated_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted hover:text-fg text-xs underline-offset-2 hover:underline"
                    >
                      {t("editionText")}
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!compact && <p className="text-muted text-xs">{t("editionsLater")}</p>}
      {compact && (
        <Link
          href={`/acts/${act.arlis_id}?tab=about#editions`}
          className="text-primary px-2 text-xs hover:underline"
        >
          {t("editionsAll", { count: list.length })}
        </Link>
      )}
    </div>
  );
}
