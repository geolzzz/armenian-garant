import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActHeader from "@/components/act/ActHeader";
import ActText from "@/components/act/ActText";
import ActToc, { flattenToc } from "@/components/act/ActToc";
import DocSearch from "@/components/act/DocSearch";
import TocFilter from "@/components/act/TocFilter";
import EmptyState from "@/components/EmptyState";
import { BookIcon } from "@/components/ui/icons";
import { getAct, getActList } from "@/lib/data";
import type { ActListItem, Lang } from "@/lib/data/types";
import ActSkeleton from "./skeleton";

type Props = PageProps<"/[locale]/acts/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const act = await getAct(Number(id));
  return { title: act ? act.title : id };
}

/** The Armenian act and its translations in the working set. */
async function versionsOf(
  hyId: number,
): Promise<Partial<Record<Lang, ActListItem>>> {
  const out: Partial<Record<Lang, ActListItem>> = {};
  const lists = await Promise.all(
    (["hy", "ru", "en"] as Lang[]).map((lang) =>
      getActList({ lang, limit: 1000 }),
    ),
  );
  for (const list of lists)
    for (const a of list.items)
      if ((a.lang === "hy" ? a.arlis_id : a.original_id) === hyId)
        out[a.lang] = a;
  return out;
}

async function ActDetails({ params }: { params: Props["params"] }) {
  const { id } = await params;
  const t = await getTranslations("Act");
  const act = await getAct(Number(id));
  if (!act)
    return (
      <EmptyState icon={<BookIcon />} title={t("title", { id })}>
        {t("notLoaded")}
      </EmptyState>
    );

  const versions = await versionsOf(
    act.lang === "hy" ? act.arlis_id : act.original_id,
  );
  const hasToc = act.structure.length > 0;
  const tocItems = hasToc ? flattenToc(act.structure, act.lang) : [];

  return (
    <div className="flex flex-col gap-6">
      <ActHeader act={act} versions={versions} />
      <div
        className={
          hasToc
            ? "grid grid-cols-1 gap-8 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-10"
            : ""
        }
      >
        {hasToc && (
          <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
            {/* Collapsed on phones, always open on desktop. */}
            <details className="border-fg group border-y-2 lg:hidden">
              <summary className="cursor-pointer list-none py-3 font-semibold">
                {t("contents")}
              </summary>
              <div className="max-h-[60vh] overflow-y-auto px-2 pb-3">
                <TocFilter items={tocItems}>
                  <ActToc structure={act.structure} lang={act.lang} />
                </TocFilter>
              </div>
            </details>
            <div className="hidden lg:block">
              <p className="border-fg mb-2 border-b-2 px-2 pb-2 font-semibold">
                {t("contents")}
              </p>
              <TocFilter items={tocItems}>
                <ActToc structure={act.structure} lang={act.lang} />
              </TocFilter>
            </div>
          </aside>
        )}
        <div className="max-w-[52rem] min-w-0">
          <Suspense fallback={<div className="h-[74px]" />}>
            <DocSearch actId={act.arlis_id} lang={act.lang} />
          </Suspense>
          <ActText act={act} />
        </div>
      </div>
    </div>
  );
}

export default function ActPage({ params }: Props) {
  return (
    <Suspense fallback={<ActSkeleton />}>
      <ActDetails params={params} />
    </Suspense>
  );
}
