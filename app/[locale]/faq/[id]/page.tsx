import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Fragment, Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import {
  isReviewStatus,
  ReviewBadge,
  TranslationBadge,
} from "@/components/badges";
import { formatDate } from "@/components/format";
import { Link } from "@/i18n/navigation";
import { addressShort, citation, type CiteAct } from "@/lib/cite";
import { RfComparison, RfNotice } from "@/components/act/RfComparison";
import { getAct, getFaqAnswer, getFaqQuestions } from "@/lib/data";
import { parseAddress } from "@/lib/data/address";
import type { Lang } from "@/lib/data/types";
import {
  faqText,
  faqTrail,
  isPublished,
  numberFaq,
  type NumberedFaq,
} from "@/lib/faq";
import { normAnchor } from "@/lib/search/citation";
import { styleOf } from "@/lib/xref/context";

type Props = PageProps<"/[locale]/faq/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const [t, locale, answer] = await Promise.all([
    getTranslations("Faq"),
    getLocale(),
    getFaqAnswer(id),
  ]);
  return { title: answer ? faqText(answer.question, locale) : t("title") };
}

interface NormView {
  n: number;
  label: string;
  labelLang: Lang;
  href: string | null;
  quote: string;
  why: string;
}

/** Requisites of a cited norm in the interface language when a translation of the act exists. */
async function normViews(
  shown: NumberedFaq,
  locale: Lang,
): Promise<NormView[]> {
  return Promise.all(
    shown.norms.map(async (n, i) => {
      const a = parseAddress(n.address);
      const act = a ? await getAct(a.arlisId) : null;
      const trId = act && locale !== "hy" ? act.translations?.[locale] : null;
      const tr = trId ? await getAct(trId) : null;
      const shown = tr ?? act;
      const cite: CiteAct | null =
        act && shown
          ? {
              lang: shown.lang,
              title: shown.title,
              number: act.number || null,
              adopted: act.dates.adopted,
              base: act.base_id ?? act.arlis_id,
              style: styleOf(act),
            }
          : null;
      return {
        n: i + 1,
        label:
          cite && a?.article
            ? citation(
                { article: a.article, part: a.part, point: a.point },
                cite,
              )
            : n.address,
        labelLang: shown?.lang ?? "hy",
        href:
          a?.article && act
            ? `/acts/${a.arlisId}#${normAnchor(a.article, a.part, a.point)}`
            : null,
        quote: n.quote,
        why: faqText(n.why, locale),
      };
    }),
  );
}

/** A paragraph of the answer with its norm markers [1] turned into links to the norm list. */
function Marked({ text }: { text: string }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\[(\d+)\]$/.exec(p);
        return m ? (
          <a
            key={i}
            href={`#norm-${m[1]}`}
            className="text-primary num align-super text-[0.7em] font-semibold no-underline hover:underline"
          >
            [{m[1]}]
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        );
      })}
    </>
  );
}

const paragraphs = (s: string) =>
  s
    .split(/\n\s*\n|\n/)
    .map((x) => x.trim())
    .filter(Boolean);

async function Body({ id }: { id: string }) {
  const [t, locale, answer, questions] = await Promise.all([
    getTranslations("Faq"),
    getLocale(),
    getFaqAnswer(id),
    getFaqQuestions(),
  ]);
  if (!answer) notFound();
  const lang = locale as Lang;
  // Footnotes are numbered here, by first appearance in this language (fix-review-01, A2).
  const shown = numberFaq(answer, locale);
  const rf = answer.rf_compare?.by_lang[locale as Lang] ?? null;
  const [trail, norms] = await Promise.all([
    faqTrail(answer.tree_path),
    normViews(shown, lang),
  ]);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const related = answer.related
    .map((r) => byId.get(r))
    .filter((q): q is NonNullable<typeof q> => !!q);
  const parent = trail.at(-1);
  const approved = answer.status === "lawyer_approved";
  const tx = (x: Partial<Record<Lang, string>>) => faqText(x, locale);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <article className="flex min-w-0 flex-col gap-8">
        <header className="flex flex-col gap-3">
          <nav aria-label="breadcrumb" className="text-muted text-sm">
            <Link
              href="/faq"
              className="hover:text-fg underline-offset-4 hover:underline"
            >
              {t("title")}
            </Link>
            {trail.map((n) => (
              <Fragment key={n.id}>
                <span aria-hidden className="mx-2">
                  /
                </span>
                <Link
                  href={`/faq#${n.id}`}
                  className="hover:text-fg underline-offset-4 hover:underline"
                >
                  {tx(n.title)}
                </Link>
              </Fragment>
            ))}
          </nav>
          <h1 className="display max-w-[30ch] text-[28px] text-balance sm:text-[34px]">
            {tx(answer.question)}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {/* The stored status, named as in the review queue (B7); "checked automatically"
                is given only after both checks, quotes and statement-norm (A2). */}
            <ReviewBadge
              status={
                answer.status === "auto_verified" && !answer.checks?.footnotes
                  ? "needs_fix"
                  : isReviewStatus(answer.status)
                    ? answer.status
                    : "draft"
              }
            />
            {locale !== "hy" && <TranslationBadge official={false} />}
          </div>
          {!approved && (
            <p className="bg-warn-soft text-warn rounded-[3px] px-3 py-2 text-sm">
              {t("aiNote")}
            </p>
          )}
        </header>

        <section aria-labelledby="short" className="flex flex-col gap-2">
          <h2 id="short" className="sr-only">
            {t("short")}
          </h2>
          <p className="border-primary border-l-4 pl-4 text-[18px] leading-snug font-medium">
            <Marked text={shown.short} />
          </p>
        </section>

        <section aria-labelledby="full" className="flex flex-col gap-3">
          <h2 id="full" className="border-fg border-b-2 pb-2 font-semibold">
            {t("full")}
          </h2>
          <div className="flex max-w-[68ch] flex-col gap-3 leading-relaxed">
            {paragraphs(shown.full).map((p, i) => (
              <p key={i}>
                <Marked text={p} />
              </p>
            ))}
          </div>
        </section>

        {answer.steps.length > 0 && (
          <section aria-labelledby="steps" className="flex flex-col gap-3">
            <h2 id="steps" className="border-fg border-b-2 pb-2 font-semibold">
              {t("steps")}
            </h2>
            <ol className="flex max-w-[68ch] list-decimal flex-col gap-2 pl-6 leading-relaxed marker:font-semibold">
              {shown.steps.map((s, i) => (
                <li key={i}>
                  {/* the list numbers the steps; drop a number the model wrote itself */}
                  <Marked text={s.replace(/^\s*\d+[.)]\s*/, "")} />
                </li>
              ))}
            </ol>
          </section>
        )}

        <section aria-labelledby="norms" className="flex flex-col gap-3">
          <h2 id="norms" className="border-fg border-b-2 pb-2 font-semibold">
            {t("norms")}
          </h2>
          <ol className="flex flex-col gap-5">
            {norms.map((n) => (
              <li
                key={n.n}
                id={`norm-${n.n}`}
                className="grid scroll-mt-24 grid-cols-[2rem_minmax(0,1fr)] gap-x-2"
              >
                <span className="text-primary num font-semibold">[{n.n}]</span>
                <div className="flex flex-col gap-2">
                  {n.href ? (
                    <Link
                      href={n.href}
                      lang={n.labelLang}
                      className="text-primary font-medium hover:underline"
                    >
                      {n.label}
                    </Link>
                  ) : (
                    <span className="font-medium">{n.label}</span>
                  )}
                  <blockquote
                    lang="hy"
                    className="prose-law border-primary bg-primary-soft border-l-4 px-4 py-2 text-[15px]"
                  >
                    «{n.quote}»
                  </blockquote>
                  {n.why && (
                    <p className="text-muted text-sm leading-snug">{n.why}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <p className="text-muted text-xs">
            {t("normsNote", { date: formatDate(locale, answer.as_of) })}
          </p>
        </section>

        {answer.practice.length > 0 && (
          <section aria-labelledby="practice" className="flex flex-col gap-3">
            <div className="border-fg flex flex-wrap items-baseline justify-between gap-2 border-b-2 pb-2">
              <h2 id="practice" className="font-semibold">
                {t("practice")}
              </h2>
              <span className="bg-warn-soft text-warn rounded-[3px] px-1.5 text-xs leading-5 font-medium">
                {t("practiceAi")}
              </span>
            </div>
            <ul className="flex flex-col gap-4">
              {answer.practice.map((p) => (
                <li key={p.id} className="flex flex-col gap-1">
                  <Link
                    href={`/practice/${p.id}`}
                    className="text-primary num text-sm font-medium hover:underline"
                  >
                    {t("practiceRef", {
                      number: p.case_number ?? p.id,
                      date: formatDate(locale, p.date),
                    })}
                  </Link>
                  <p lang="hy" className="leading-relaxed">
                    {p.position}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {answer.caveats.length > 0 && (
          <section aria-labelledby="caveats" className="flex flex-col gap-3">
            <h2
              id="caveats"
              className="border-fg border-b-2 pb-2 font-semibold"
            >
              {t("caveats")}
            </h2>
            <ul className="flex max-w-[68ch] list-disc flex-col gap-2 pl-6 leading-relaxed">
              {shown.caveats.map((c, i) => (
                <li key={i}>
                  <Marked text={c} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {rf && (
          <section aria-labelledby="rf-diff" className="flex flex-col gap-3">
            <h2
              id="rf-diff"
              className="border-fg border-b-2 pb-2 font-semibold"
            >
              {t("rfDiff")}
            </h2>
            <p className="text-muted max-w-[68ch] text-sm">
              {t("rfDiffLead", {
                article: addressShort(rf.ra.address, locale as Lang),
              })}
            </p>
            <RfComparison data={rf} locale={locale as Lang} idPrefix="faq-rf" />
            <RfNotice data={rf} locale={locale as Lang} />
          </section>
        )}

        <p className="text-muted border-border border-t pt-3 text-xs">
          {t("footer", { date: formatDate(locale, answer.as_of) })}
        </p>
      </article>

      <aside className="flex flex-col gap-6">
        <div className="flex flex-col gap-6 lg:sticky lg:top-24">
          {parent && (
            <section className="border-fg flex flex-col gap-2 border-t-2 pt-3">
              <h2 className="text-muted text-sm font-semibold">
                {t("topicBox")}
              </h2>
              <Link
                href={`/faq#${parent.id}`}
                className="hover:text-primary font-medium underline-offset-4 hover:underline"
              >
                {tx(parent.title)}
              </Link>
              {trail.length > 1 && (
                <span className="text-muted text-sm">{tx(trail[0].title)}</span>
              )}
            </section>
          )}
          {related.length > 0 && (
            <section className="border-fg flex flex-col gap-2 border-t-2 pt-3">
              <h2 className="text-muted text-sm font-semibold">
                {t("seeAlso")}
              </h2>
              <ul className="flex flex-col">
                {related.map((q) => (
                  <li
                    key={q.id}
                    className="border-border border-b py-2 text-sm leading-snug last:border-b-0"
                  >
                    {isPublished(q) ? (
                      <Link
                        href={`/faq/${q.id}`}
                        className="hover:text-primary underline-offset-4 hover:underline"
                      >
                        {tx(q.question)}
                      </Link>
                    ) : (
                      <span className="text-muted" title={t("legendGrey")}>
                        {tx(q.question)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}

async function Page({ params }: { params: Props["params"] }) {
  const { id } = await params;
  return <Body id={id} />;
}

export default function FaqAnswerPage(props: Props) {
  return (
    <Suspense fallback={<ActListSkeleton />}>
      <Page params={props.params} />
    </Suspense>
  );
}
