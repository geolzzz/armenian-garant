import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getActBrief } from "@/lib/data";
import type { Act, Lang } from "@/lib/data/types";
import { formatDate } from "../format";
import { cn } from "../ui/cn";

/** "Briefly" tab: the editorial AI annotation of the act, if one has been prepared. */
export default async function ActBriefPanel({
  act,
  hyId,
}: {
  act: Act;
  hyId: number;
}) {
  const t = await getTranslations("Act");
  const ts = await getTranslations("Status");
  const locale = (await getLocale()) as Lang;
  const format = await getFormatter();
  const brief = await getActBrief(hyId);
  if (!brief)
    return <p className="text-muted max-w-[46rem] py-6">{t("briefNone")}</p>;
  const text = brief.summary[locale] || brief.summary.hy;
  return (
    <article className="flex max-w-[46rem] flex-col gap-5">
      <div className="bg-surface-2 flex flex-col gap-1 border-l-[3px] border-[var(--warn)] px-3 py-2 text-[13px]">
        <p className="font-medium">{t("briefNote")}</p>
        <p className="text-muted">
          <span
            className={cn(
              brief.status === "auto_verified"
                ? "text-[var(--ok)]"
                : "text-[var(--warn)]",
            )}
          >
            {ts(brief.status)}
          </span>
          {" · "}
          {t("briefMeta", {
            date: formatDate(format, brief.generated_at.slice(0, 10)),
            source: formatDate(format, brief.source_fetched_at.slice(0, 10)),
          })}
        </p>
      </div>
      <div
        lang={brief.summary[locale] ? locale : "hy"}
        className="prose-law flex flex-col gap-3"
      >
        {text.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {brief.key_articles.length > 0 && (
        <section aria-labelledby="brief-key" className="flex flex-col gap-2">
          <h2
            id="brief-key"
            className="border-fg border-b-2 pb-1 font-sans text-lg font-semibold"
          >
            {t("briefKey")}
          </h2>
          <ul className="flex flex-col">
            {brief.key_articles.map((k) => (
              <li
                key={k.article}
                className="border-border grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b py-2 text-sm"
              >
                <Link
                  href={`/acts/${act.arlis_id}#art-${k.article}`}
                  className="text-primary num font-medium hover:underline"
                >
                  {t("article", { number: k.article })}
                </Link>
                <span>{k.why[locale] || k.why.hy}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
