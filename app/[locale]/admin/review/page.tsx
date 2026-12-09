import type { Metadata } from "next";
import { addressShort } from "@/lib/cite";
import { notFound, redirect } from "next/navigation";
import { reviewAccess } from "@/lib/auth/review-access";
import { connection } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ReviewForm from "@/components/admin/ReviewForm";
import RfReview from "@/components/admin/RfReview";
import ChecklistReview from "@/components/admin/ChecklistReview";
import ChangeReview from "@/components/admin/ChangeReview";
import ActListSkeleton from "@/components/ActListSkeleton";
import PageHeader from "@/components/PageHeader";
import { isReviewStatus, REVIEW_TONE } from "@/components/badges";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import { Link } from "@/i18n/navigation";
import { getArticle } from "@/lib/data";
import type { ArticleResult, Lang } from "@/lib/data/types";
import {
  getReviewItem,
  getReviewQueue,
  getReviewStats,
  type ReviewIssue,
} from "@/lib/data/review";
import { faqText } from "@/lib/faq";
import { normAnchor } from "@/lib/search/citation";
import { cn } from "@/components/ui/cn";

type Props = PageProps<"/[locale]/admin/review">;


export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin");
  return { title: t("title"), robots: { index: false, follow: false } };
}

const SEVERITY_TONE: Record<ReviewIssue["severity"], BadgeTone> = {
  critical: "danger",
  major: "warn",
  minor: "neutral",
  unknown: "neutral",
};

const STATUS_TONE: Record<string, BadgeTone> = REVIEW_TONE;

/** Text of the cited unit as the current edition has it: point, part with its points, or article. */
function unitText(r: ArticleResult): string {
  if (r.point)
    return [
      r.point.text,
      ...(r.point.subpoints ?? []).map((s) => `${s.number}) ${s.text}`),
    ].join("\n");
  const partText = (p: NonNullable<ArticleResult["part"]>) =>
    [
      p.numbered === false ? p.text : `${p.number}. ${p.text}`,
      ...(p.points ?? []).map((pt) => `${pt.number}) ${pt.text}`),
    ].join("\n");
  if (r.part) return partText(r.part);
  return (r.article.parts ?? []).map(partText).join("\n");
}

async function Body({
  selected,
  tab,
  rfKey,
  clType,
}: {
  selected?: string;
  tab: "answers" | "rf" | "checklists" | "changes";
  rfKey?: string;
  clType?: string;
}) {
  await connection();
  const access = await reviewAccess();
  if (!access.ok) {
    if (access.reason === "login")
      redirect(`/${await getLocale()}/login?next=${encodeURIComponent(`/${await getLocale()}/admin/review`)}`);
    notFound();
  }

  const [t, ts, locale, queue] = await Promise.all([
    getTranslations("Admin"),
    getTranslations("Status"),
    getLocale(),
    getReviewQueue(),
  ]);
  const lang = locale as Lang;
  const tabs = (
    <nav aria-label={t("tabs")} className="border-border flex gap-1 border-b">
      {(["answers", "rf", "checklists", "changes"] as const).map((k) => (
        <Link
          key={k}
          href={k === "answers" ? "/admin/review" : `/admin/review?tab=${k}`}
          aria-current={tab === k ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm",
            tab === k
              ? "border-primary font-semibold"
              : "text-muted hover:text-fg border-transparent",
          )}
        >
          {t(`tab_${k}`)}
        </Link>
      ))}
    </nav>
  );
  if (tab === "changes")
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} lead={t("leadChanges")} />
        <p className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm">
          {t("localOnly")}
        </p>
        {tabs}
        <ChangeReview selected={rfKey} locale={lang} />
      </div>
    );
  if (tab === "checklists")
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} lead={t("leadChecklists")} />
        <p className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm">
          {t("localOnly")}
        </p>
        {tabs}
        <ChecklistReview selected={clType} locale={lang} />
      </div>
    );
  if (tab === "rf")
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} lead={t("leadRf")} />
        <p className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm">
          {t("localOnly")}
        </p>
        {tabs}
        <RfReview selected={rfKey} locale={lang} />
      </div>
    );
  const tx = (x: Partial<Record<Lang, string>>) => faqText(x, locale);
  // the same names as on the public pages (messages Status.*, B7)
  const statusName = (s: string) => (isReviewStatus(s) ? ts(s) : s);
  const typeName = (s: string) =>
    t.has(`type.${s}` as never) ? t(`type.${s}` as never) : s;

  const id = selected ?? queue[0]?.id;
  const [item, stats] = await Promise.all([
    id ? getReviewItem(id) : null,
    getReviewStats(queue),
  ]);
  const norms = item
    ? await Promise.all(
        item.norms.map(async (n) => ({
          ...n,
          found: await getArticle(n.address),
        })),
      )
    : [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("title")} lead={t("lead")} />
      <p className="bg-warn-soft text-warn self-start rounded-[3px] px-3 py-2 text-sm">
        {t("localOnly")}
      </p>
      {tabs}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[24rem_minmax(0,1fr)]">
        <section aria-labelledby="queue" className="flex min-w-0 flex-col">
          <h2 id="queue" className="border-fg border-b-2 pb-2 font-semibold">
            {t("queue")}{" "}
            <span className="text-muted num font-normal">{queue.length}</span>
          </h2>
          <ol className="lg:max-h-[75vh] lg:overflow-y-auto">
            {queue.map((q) => (
              <li key={q.id} className="border-border border-b">
                <Link
                  href={`/admin/review?id=${q.id}`}
                  aria-current={q.id === id ? "page" : undefined}
                  className={cn(
                    "hover:bg-surface-2 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-1 px-2 py-2.5 text-sm",
                    q.id === id && "bg-surface-2 border-primary border-l-4",
                  )}
                >
                  <span
                    className="num text-muted row-span-2 text-right font-semibold"
                    title={t("priority")}
                  >
                    {q.priority}
                  </span>
                  <span className="leading-snug">{tx(q.question)}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge tone={STATUS_TONE[q.status] ?? "neutral"} dot>
                      {statusName(q.status)}
                    </Badge>
                    {q.critical > 0 && (
                      <Badge tone="danger">
                        {t("severity.critical")} {q.critical}
                      </Badge>
                    )}
                    {q.major > 0 && (
                      <Badge tone="warn">
                        {t("severity.major")} {q.major}
                      </Badge>
                    )}
                    {!q.hasAnswer && (
                      <span className="text-muted">{t("noAnswer")}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        {item ? (
          <article className="flex min-w-0 flex-col gap-6">
            <header className="flex flex-col gap-2">
              <h2 className="display text-[24px] text-balance sm:text-[28px]">
                {tx(item.question)}
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge tone={STATUS_TONE[item.status] ?? "neutral"} dot>
                  {statusName(item.status)}
                </Badge>
                {item.reviewed_by && (
                  <span className="text-muted">{item.reviewed_by}</span>
                )}
                <Link
                  href={`/faq/${item.id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {t("openPublic")}
                </Link>
              </div>
            </header>

            <section
              aria-labelledby="rv-issues"
              className="flex flex-col gap-2"
            >
              <h3
                id="rv-issues"
                className="border-fg border-b-2 pb-2 font-semibold"
              >
                {t("reviewer")}
              </h3>
              {!item.review ? (
                <p className="text-muted text-sm">{t("notReviewed")}</p>
              ) : item.review.issues.length === 0 &&
                item.review.citations.length === 0 ? (
                <p className="text-muted text-sm">{t("reviewerNone")}</p>
              ) : (
                <ul className="flex flex-col">
                  {item.review.citations.map((c, i) => (
                    <li
                      key={`c${i}`}
                      className="border-border border-b py-2 text-sm"
                    >
                      <Badge tone="danger">{t("quote")}</Badge>{" "}
                      <span lang="ru">{c}</span>
                    </li>
                  ))}
                  {item.review.issues.map((i, k) => (
                    <li
                      key={k}
                      className="border-border flex flex-col gap-1 border-b py-2 text-sm"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={SEVERITY_TONE[i.severity] ?? "neutral"}
                          dot
                        >
                          {t.has(`severity.${i.severity}` as never)
                            ? t(`severity.${i.severity}` as never)
                            : i.severity}
                        </Badge>
                        <span className="text-muted">{typeName(i.type)}</span>
                        {i.address && (
                          <code className="text-muted num text-xs">
                            {i.address}
                          </code>
                        )}
                      </span>
                      <span lang="ru" className="leading-relaxed">
                        {i.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {item.fix_reasons && item.fix_reasons.length > 0 && (
                <details className="text-sm">
                  <summary className="text-muted cursor-pointer">
                    {t("fixReasons")}
                  </summary>
                  <ul className="mt-1 list-disc pl-5">
                    {item.fix_reasons.map((r, k) => (
                      <li key={k}>{r}</li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <section
                aria-labelledby="rv-answer"
                className="flex min-w-0 flex-col gap-3"
              >
                <h3
                  id="rv-answer"
                  className="border-fg border-b-2 pb-2 font-semibold"
                >
                  {t("answer")}
                </h3>
                <p className="border-primary border-l-4 pl-3 leading-snug font-medium">
                  {tx(item.short_answer)}
                </p>
                <div className="flex flex-col gap-2 text-sm leading-relaxed">
                  {tx(item.full_answer)
                    .split(/\n+/)
                    .filter((p) => p.trim())
                    .map((p, k) => (
                      <p key={k}>{p}</p>
                    ))}
                </div>
                {item.steps.length > 0 && (
                  <>
                    <h4 className="text-sm font-semibold">{t("steps")}</h4>
                    <ol className="list-decimal pl-5 text-sm leading-relaxed">
                      {item.steps.map((s, k) => (
                        <li key={k}>{tx(s).replace(/^\s*\d+[.)]\s*/, "")}</li>
                      ))}
                    </ol>
                  </>
                )}
              </section>

              <section
                aria-labelledby="rv-norms"
                className="flex min-w-0 flex-col gap-3"
              >
                <h3
                  id="rv-norms"
                  className="border-fg border-b-2 pb-2 font-semibold"
                >
                  {t("norms")}
                </h3>
                <ol className="flex flex-col gap-4">
                  {norms.map((n, k) => {
                    const a = n.found?.address;
                    return (
                      <li key={k} className="flex flex-col gap-1.5 text-sm">
                        <span className="flex flex-wrap items-baseline gap-2">
                          <span className="num text-primary font-semibold">
                            [{k + 1}]
                          </span>
                          {a?.article ? (
                            <Link
                              href={`/acts/${a.arlisId}#${normAnchor(a.article, a.part, a.point)}`}
                              className="text-primary num underline-offset-4 hover:underline"
                              title={n.address}
                            >
                              {addressShort(n.address, locale as Lang)}
                            </Link>
                          ) : (
                            <code className="num">{n.address}</code>
                          )}
                        </span>
                        <span className="text-muted text-xs">{t("quote")}</span>
                        <blockquote
                          lang="hy"
                          className="border-border-strong border-l-2 pl-3 font-serif"
                        >
                          {n.quote}
                        </blockquote>
                        <span className="text-muted text-xs">
                          {t("normText")}
                        </span>
                        {n.found ? (
                          <p
                            lang="hy"
                            className="bg-surface-2 rounded-[3px] px-3 py-2 font-serif whitespace-pre-line"
                          >
                            {unitText(n.found)}
                          </p>
                        ) : (
                          <p className="text-danger">{t("normMissing")}</p>
                        )}
                        {tx(n.why) && <p className="text-muted">{tx(n.why)}</p>}
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>

            <ReviewForm
              key={item.id}
              id={item.id}
              locale={lang}
              short={item.short_answer}
              full={item.full_answer}
            />
          </article>
        ) : (
          <p className="text-muted">{t("pick")}</p>
        )}
      </div>

      <section aria-labelledby="rv-stats" className="flex flex-col gap-3">
        <h2 id="rv-stats" className="border-fg border-b-2 pb-2 font-semibold">
          {t("stats")}
        </h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <table className="text-sm">
            <tbody>
              <tr className="border-border border-b">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {t("total")}
                </th>
                <td className="num text-right font-semibold">{stats.total}</td>
              </tr>
              {Object.entries(stats.byStatus).map(([s, n]) => (
                <tr key={s} className="border-border border-b">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {statusName(s)}
                  </th>
                  <td className="num text-right">{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col gap-1 text-sm">
            <h3 className="font-semibold">{t("issueTypes")}</h3>
            <table>
              <tbody>
                {stats.issueTypes.map(([type, n]) => (
                  <tr key={type} className="border-border border-b">
                    <th scope="row" className="py-1.5 text-left font-normal">
                      {typeName(type)}
                    </th>
                    <td className="num text-right">{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <h3 className="font-semibold">{t("lastComments")}</h3>
            <ul className="flex flex-col">
              {stats.comments.map((c, k) => (
                <li key={k} className="border-border border-b py-1.5">
                  <Link
                    href={`/admin/review?id=${c.id}`}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {statusName(
                      c.action === "reject" ? "rejected" : "lawyer_approved",
                    )}
                  </Link>{" "}
                  {c.comment}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}

async function Page({ searchParams }: { searchParams: Props["searchParams"] }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : undefined;
  const rfKey = typeof sp.key === "string" ? sp.key : undefined;
  const clType = typeof sp.type === "string" ? sp.type : undefined;
  return (
    <Body
      selected={id}
      tab={sp.tab === "rf" || sp.tab === "checklists" || sp.tab === "changes" ? sp.tab : "answers"}
      rfKey={rfKey}
      clType={clType}
    />
  );
}

/** Lawyer review of editorial answers (step 12.3). Editors and admins only (lib/auth/review-access.ts). */
export default function AdminReviewPage(props: Props) {
  return (
    <Suspense fallback={<ActListSkeleton />}>
      <Page searchParams={props.searchParams} />
    </Suspense>
  );
}
