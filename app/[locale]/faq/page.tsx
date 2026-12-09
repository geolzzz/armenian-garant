import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import { ReviewBadge } from "@/components/badges";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { ChatIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { faqText, faqTreeView, isPublished, type FaqNodeView } from "@/lib/faq";

type Props = PageProps<"/[locale]/faq">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Faq");
  return { title: t("title") };
}

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v) ?? "";

/** Questions of a node: answered ones are links, the others are greyed (not written yet). */
function Questions({ node, locale }: { node: FaqNodeView; locale: string }) {
  if (!node.questions.length) return null;
  return (
    <ul className="flex flex-col">
      {node.questions.map((q) => (
        <li
          key={q.id}
          className="border-border border-b py-1.5 last:border-b-0"
        >
          {isPublished(q) ? (
            <Link
              href={`/faq/${q.id}`}
              lang={locale}
              className="hover:text-primary leading-snug underline-offset-4 hover:underline"
            >
              {faqText(q.question, locale)}
            </Link>
          ) : (
            <span lang={locale} className="text-muted leading-snug">
              {faqText(q.question, locale)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Count({ node }: { node: FaqNodeView }) {
  return (
    <span className="text-muted num shrink-0 text-xs font-normal">
      {node.answered}/{node.total}
    </span>
  );
}

/** A topic or subtopic: folds like a chapter of a code's table of contents. */
function Topic({
  node,
  locale,
  open,
}: {
  node: FaqNodeView;
  locale: string;
  open: boolean;
}) {
  return (
    <details
      id={node.node.id}
      open={open}
      className="group border-border scroll-mt-24 border-b"
    >
      <summary className="hover:text-primary flex cursor-pointer list-none items-baseline justify-between gap-3 py-2.5 font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex items-baseline gap-2">
          <span
            aria-hidden
            className="text-muted inline-block w-3 transition-transform group-open:rotate-90"
          >
            ›
          </span>
          <span lang={locale}>{faqText(node.node.title, locale)}</span>
        </span>
        <Count node={node} />
      </summary>
      <div className="flex flex-col gap-2 pb-3 pl-5">
        <Questions node={node} locale={locale} />
        {node.children.map((c) => (
          <Topic key={c.node.id} node={c} locale={locale} open={open} />
        ))}
      </div>
    </details>
  );
}

async function Body({ searchParams }: { searchParams: Props["searchParams"] }) {
  const q = one((await searchParams).q).trim();
  const [t, locale, spheres] = await Promise.all([
    getTranslations("Faq"),
    getLocale(),
    faqTreeView(q),
  ]);
  const answered = spheres.reduce((s, x) => s + x.answered, 0);
  const total = spheres.reduce((s, x) => s + x.total, 0);

  return (
    <div className="flex flex-col gap-6">
      <form
        role="search"
        action=""
        className="border-fg flex flex-col gap-2 border-t-2 pt-4 sm:flex-row sm:items-end"
      >
        <label className="flex flex-1 flex-col gap-1 text-sm">
          <span className="text-muted">{t("search")}</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={t("searchPlaceholder")}
            className="border-border-strong bg-surface h-10 rounded-[3px] border px-3"
          />
        </label>
        <button
          type="submit"
          className="bg-primary text-primary-fg h-10 rounded-[3px] px-4 text-sm font-medium"
        >
          {t("find")}
        </button>
      </form>

      {total === 0 ? (
        <EmptyState
          icon={<ChatIcon />}
          title={q ? t("nothingFound") : t("empty")}
        />
      ) : (
        <>
          <p className="text-muted text-sm">
            {t("counts", { answered, total })}
          </p>
          <div className="flex flex-col gap-8">
            {spheres.map((s) => (
              <section
                key={s.node.id}
                id={s.node.id}
                aria-labelledby={`h-${s.node.id}`}
                className="scroll-mt-24"
              >
                <h2
                  id={`h-${s.node.id}`}
                  className="border-fg flex items-baseline justify-between gap-3 border-b-2 pb-2 text-lg font-semibold"
                >
                  <span lang={locale}>{faqText(s.node.title, locale)}</span>
                  <Count node={s} />
                </h2>
                <Questions node={s} locale={locale} />
                {s.children.map((c) => (
                  <Topic key={c.node.id} node={c} locale={locale} open={!!q} />
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default async function FaqPage(props: Props) {
  const t = await getTranslations("Faq");
  const legend = [
    ["auto_verified", t("legendAi")],
    ["lawyer_approved", t("legendLawyer")],
  ] as const;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <PageHeader title={t("title")} lead={t("lead")} />
        <Suspense fallback={<ActListSkeleton />}>
          <Body searchParams={props.searchParams} />
        </Suspense>
      </div>
      <aside>
        <div className="border-fg flex flex-col gap-4 border-t-2 pt-4 lg:sticky lg:top-24">
          <h2 className="font-semibold">{t("legendTitle")}</h2>
          <ul className="flex flex-col gap-4">
            {legend.map(([status, text]) => (
              <li key={status} className="flex flex-col items-start gap-1.5">
                <ReviewBadge status={status} />
                <span className="text-muted text-sm">{text}</span>
              </li>
            ))}
            <li className="flex flex-col items-start gap-1.5">
              <span className="text-muted text-sm font-medium">
                {t("greyTitle")}
              </span>
              <span className="text-muted text-sm">{t("legendGrey")}</span>
            </li>
          </ul>
          <p className="text-muted border-border border-t pt-3 text-xs">
            {t("aiNote")}
          </p>
        </div>
      </aside>
    </div>
  );
}
