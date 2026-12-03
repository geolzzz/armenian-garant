import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActListSkeleton from "@/components/ActListSkeleton";
import ActRow from "@/components/ActRow";
import EmptyState from "@/components/EmptyState";
import SearchBox from "@/components/SearchBox";
import Badge from "@/components/ui/Badge";
import Skeleton from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";
import { SearchIcon } from "@/components/ui/icons";
import { getActList } from "@/lib/data";

type Props = PageProps<"/[locale]/search">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Search");
  return { title: t("title") };
}

// Frame for step 04: for now the query matches act titles and numbers; full-text search
// over norms, practice and answers fills the other tabs later.
async function Results({
  searchParams,
}: {
  searchParams: Props["searchParams"];
}) {
  const t = await getTranslations("Search");
  const tc = await getTranslations("Common");
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 200) ?? "";
  const result = q
    ? await getActList({ query: q, limit: 50, sort: "title" })
    : null;

  const tabs = [
    { key: "tabAll", count: result?.total, active: true },
    { key: "tabActs", count: result?.total },
    { key: "tabNorms" },
    { key: "tabPractice" },
    { key: "tabFaq" },
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <SearchBox key={q} size="lg" defaultValue={q} autoFocus={!q} />
      <div
        role="tablist"
        aria-label={t("title")}
        className="border-border -mx-4 flex gap-1 overflow-x-auto border-b px-4"
      >
        {tabs.map((tab) => {
          const disabled = !("count" in tab);
          return (
            <button
              key={tab.key}
              role="tab"
              type="button"
              aria-selected={"active" in tab}
              disabled={disabled}
              title={disabled ? tc("inDevelopment") : undefined}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap",
                "active" in tab
                  ? "border-primary text-primary font-semibold"
                  : "text-muted border-transparent",
                disabled && "opacity-50",
              )}
            >
              {t(tab.key)}
              {"count" in tab && tab.count !== undefined && (
                <Badge>{tab.count}</Badge>
              )}
            </button>
          );
        })}
      </div>
      {!result ? (
        <EmptyState icon={<SearchIcon />} title={t("prompt")}>
          {t("lead")}
        </EmptyState>
      ) : result.total === 0 ? (
        <EmptyState icon={<SearchIcon />} title={t("noResults")} />
      ) : (
        <section aria-live="polite" className="flex flex-col gap-3">
          <p className="text-muted text-sm">
            {t("results", { q, count: result.total })}
          </p>
          <ul className="flex flex-col gap-3">
            {result.items.map((a) => (
              <ActRow key={a.arlis_id} act={a} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const t = await getTranslations("Search");
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="sr-only">{t("title")}</h1>
      <Suspense
        fallback={
          <div className="flex flex-col gap-6">
            <Skeleton className="h-16 rounded-[4px]" />
            <Skeleton className="h-10" />
            <ActListSkeleton rows={3} />
          </div>
        }
      >
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
