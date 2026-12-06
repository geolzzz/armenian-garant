import { getTranslations } from "next-intl/server";
import Badge from "@/components/ui/Badge";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import { addressShort } from "@/lib/cite";
import { getArticle } from "@/lib/data";
import { getRfArticleTexts, getRfReviewQueue } from "@/lib/data/review-rf";
import type { Lang, RfArticle, StructureNode } from "@/lib/data/types";
import { normAnchor } from "@/lib/search/citation";
import RfReviewForm from "./RfReviewForm";

function articleText(a: StructureNode): string {
  return (a.parts ?? [])
    .map((p) =>
      [
        p.numbered === false ? p.text : `${p.number}. ${p.text}`,
        ...(p.points ?? []).map((pt) => `${pt.number}) ${pt.text}`),
      ].join("\n"),
    )
    .join("\n");
}

/**
 * Step 16: the lawyer checks the RA-RF map. Rows waiting for review (partial matches of low
 * confidence) come first; the lawyer keeps the Russian articles that do correspond, or says that
 * none does. Decisions go to lib/compare/concordance_edits.json.
 */
export default async function RfReview({
  selected,
  locale,
}: {
  selected?: string;
  locale: Lang;
}) {
  const t = await getTranslations("AdminRf");
  const queue = await getRfReviewQueue();
  const waiting = queue.filter((q) => q.row.review && !q.edit).length;
  const item =
    queue.find((q) => q.row.ra_base === selected) ?? queue[0] ?? null;
  const [ra, rfTexts] = item
    ? await Promise.all([
        getArticle(item.row.ra_address),
        getRfArticleTexts(item.row.matches.map((m) => m.rf)),
      ])
    : [null, {} as Record<string, RfArticle>];

  if (!queue.length) return <p className="text-muted">{t("empty")}</p>;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <section aria-labelledby="rf-queue" className="flex min-w-0 flex-col">
        <h2 id="rf-queue" className="border-fg border-b-2 pb-2 font-semibold">
          {t("queue")}{" "}
          <span className="text-muted num font-normal">
            {t("waiting", { n: waiting, total: queue.length })}
          </span>
        </h2>
        <ol className="lg:max-h-[75vh] lg:overflow-y-auto">
          {queue.map((q) => {
            const key = q.row.ra_base;
            const current = key === item?.row.ra_base;
            return (
              <li key={key} className="border-border border-b">
                <Link
                  href={`/admin/review?tab=rf&key=${encodeURIComponent(key)}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "hover:bg-surface-2 flex flex-col gap-1 px-2 py-2.5 text-sm",
                    current && "bg-surface-2 border-primary border-l-4",
                  )}
                >
                  <span className="leading-snug">
                    <span className="num font-semibold">
                      {addressShort(q.row.ra_address, locale)}
                    </span>{" "}
                    <span lang="hy">{q.row.ra_title}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    {q.edit ? (
                      <Badge
                        tone={q.edit.action === "confirm" ? "ok" : "neutral"}
                        dot
                      >
                        {t(`decided_${q.edit.action}`)}
                      </Badge>
                    ) : q.row.review ? (
                      <Badge tone="warn" dot>
                        {t("needsReview")}
                      </Badge>
                    ) : null}
                    <span className="text-muted">
                      {t(`match_${q.row.match}`)}
                      {q.row.matches.length > 0 &&
                        `, ${t("confidence", { n: Math.round(q.confidence * 100) })}`}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      {item && (
        <article className="flex min-w-0 flex-col gap-6">
          <header className="flex flex-col gap-1">
            <h2 className="display text-[22px] text-balance sm:text-[26px]">
              <span className="num">
                {addressShort(item.row.ra_address, locale)}
              </span>{" "}
              <span lang="hy">{item.row.ra_title}</span>
            </h2>
            {item.row.note && (
              <p lang="ru" className="text-muted text-sm">
                {t("modelNote")}: {item.row.note}
              </p>
            )}
            {item.edit && (
              <p className="text-sm">
                {t(`decided_${item.edit.action}`)}: {item.edit.reviewer}
                {item.edit.comment && `. ${item.edit.comment}`}
              </p>
            )}
          </header>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section
              aria-labelledby="rf-ra"
              className="flex min-w-0 flex-col gap-2"
            >
              <h3
                id="rf-ra"
                className="border-fg border-b-2 pb-2 font-semibold"
              >
                {t("ra")}
              </h3>
              {ra?.address.article ? (
                <>
                  <Link
                    href={`/acts/${ra.address.arlisId}#${normAnchor(ra.address.article)}`}
                    className="text-primary text-sm underline-offset-4 hover:underline"
                  >
                    {t("openAct")}
                  </Link>
                  <p
                    lang="hy"
                    className="bg-surface-2 rounded-[3px] px-3 py-2 font-serif text-sm leading-relaxed whitespace-pre-line"
                  >
                    {articleText(ra.article)}
                  </p>
                </>
              ) : (
                <p className="text-danger text-sm">{t("raMissing")}</p>
              )}
            </section>

            <section
              aria-labelledby="rf-rf"
              className="flex min-w-0 flex-col gap-4"
            >
              <h3
                id="rf-rf"
                className="border-fg border-b-2 pb-2 font-semibold"
              >
                {t("rf")}
              </h3>
              {!item.row.matches.length && (
                <p className="text-muted text-sm">{t("noMatches")}</p>
              )}
              {item.row.matches.map((m) => {
                const a = rfTexts[m.rf];
                return (
                  <div key={m.rf} className="flex flex-col gap-1.5 text-sm">
                    <p lang="ru" className="font-semibold">
                      {a
                        ? `${a.act.short_title}, ст. ${a.article.number}. ${a.article.title ?? ""}`
                        : m.rf}
                    </p>
                    <p className="text-muted text-xs">
                      {t(`match_${m.match}`)},{" "}
                      {t("confidence", { n: Math.round(m.confidence * 100) })}
                      {a?.act.edition_as_of &&
                        `, ${t("asOf", { date: a.act.edition_as_of })}`}
                    </p>
                    {m.note && (
                      <p lang="ru" className="border-primary border-l-2 pl-2">
                        {m.note}
                      </p>
                    )}
                    {a && (
                      <details>
                        <summary className="text-primary cursor-pointer text-xs">
                          {t("rfText")}
                        </summary>
                        <p
                          lang="ru"
                          className="bg-surface-2 mt-1 rounded-[3px] px-3 py-2 font-serif leading-relaxed whitespace-pre-line"
                        >
                          {articleText(a.article)}
                        </p>
                      </details>
                    )}
                  </div>
                );
              })}
            </section>
          </div>

          <RfReviewForm
            key={item.row.ra_base}
            rowKey={item.row.ra_base}
            matches={item.row.matches.map((m) => {
              const a = rfTexts[m.rf];
              return {
                rf: m.rf,
                label: a
                  ? `${a.act.short_title}, ст. ${a.article.number}`
                  : m.rf,
              };
            })}
            kept={
              item.edit
                ? item.edit.rf_addresses
                : item.row.matches.map((m) => m.rf)
            }
          />
        </article>
      )}
    </div>
  );
}
