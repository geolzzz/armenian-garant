import { getTranslations } from "next-intl/server";
import ChangeCard from "@/components/changes/ChangeCard";
import Badge from "@/components/ui/Badge";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import { getChangeQueue } from "@/lib/data/review-changes";
import type { Lang } from "@/lib/data/types";
import ChangeReviewForm from "./ChangeReviewForm";

/**
 * Step 18: the lawyer checks explained changes of high importance. Until approved the public
 * card says «Материал редакции · ИИ · не проверено»; a rejected card shows was -> became only.
 * Decisions go to lib/changes/reviews.json.
 */
export default async function ChangeReview({
  selected,
  locale,
}: {
  selected?: string;
  locale: Lang;
}) {
  const t = await getTranslations("AdminChanges");
  const te = await getTranslations("Explained");
  const queue = await getChangeQueue();
  if (!queue.length) return <p className="text-muted">{t("empty")}</p>;
  const waiting = queue.filter((q) => !q.review).length;
  const item = queue.find((q) => q.card.id === selected) ?? queue[0];

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <section aria-labelledby="ch-queue" className="flex min-w-0 flex-col">
        <h2 id="ch-queue" className="border-fg border-b-2 pb-2 font-semibold">
          {t("queue")}{" "}
          <span className="text-muted num font-normal">
            {t("waiting", { n: waiting, total: queue.length })}
          </span>
        </h2>
        <ol className="lg:max-h-[75vh] lg:overflow-y-auto">
          {queue.map((q) => {
            const current = q.card.id === item.card.id;
            return (
              <li key={q.card.id} className="border-border border-b">
                <Link
                  href={`/admin/review?tab=changes&key=${encodeURIComponent(q.card.id)}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "hover:bg-surface-2 flex flex-col gap-1 px-2 py-2.5 text-sm",
                    current && "bg-surface-2 border-primary border-l-4",
                  )}
                >
                  <span className="leading-snug">
                    <span className="num font-semibold">
                      {te(`code_${q.card.code ?? "other"}`)}, {te("art", { n: q.card.article })}
                    </span>{" "}
                    <span lang="hy">{q.card.article_title}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    {q.review ? (
                      <Badge tone={q.review.action === "approve" ? "ok" : "neutral"}>
                        {t(`decided_${q.review.action}`)}
                      </Badge>
                    ) : (
                      <Badge tone="warn" dot>
                        {t("pending")}
                      </Badge>
                    )}
                    <span className="text-muted num">{q.card.date}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="flex min-w-0 flex-col gap-6">
        <ChangeCard card={{ ...item.card, review: item.review }} showAct headingLevel={2} />
        {item.review && (
          <p className="text-muted text-sm">
            {t("current", {
              action: t(`decided_${item.review.action}`),
              name: item.review.reviewer,
              date: item.review.at.slice(0, 10),
            })}
            {item.review.comment && `: ${item.review.comment}`}
          </p>
        )}
        <ChangeReviewForm key={item.card.id} id={item.card.id} locale={locale} />
      </section>
    </div>
  );
}
