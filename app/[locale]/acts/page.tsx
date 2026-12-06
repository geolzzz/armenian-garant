import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActFilters from "@/components/acts/ActFilters";
import ActInfiniteList from "@/components/acts/ActInfiniteList";
import ActListSkeleton from "@/components/ActListSkeleton";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import Skeleton from "@/components/ui/Skeleton";
import { ListIcon } from "@/components/ui/icons";
import {
  filtersFromParams,
  PAGE_SIZE,
  paramsFromFilters,
} from "@/lib/acts-query";
import { getActFacets, getActList } from "@/lib/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Acts");
  return { title: t("title") };
}

async function ActsContent({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/acts">["searchParams"];
}) {
  const t = await getTranslations("Acts");
  const filters = filtersFromParams(await searchParams);
  const query = paramsFromFilters(filters);
  const [facets, page] = await Promise.all([
    getActFacets(),
    getActList({ ...filters, limit: PAGE_SIZE }),
  ]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-12">
      <div className="lg:sticky lg:top-24">
        <ActFilters facets={facets} value={filters} />
      </div>
      <section aria-live="polite" className="flex min-w-0 flex-col gap-3">
        <p className="num text-sm font-medium">
          {t("found", { count: page.total })}
        </p>
        {page.total === 0 ? (
          <EmptyState
            icon={<ListIcon />}
            title={query ? t("noMatch") : t("empty")}
          />
        ) : (
          <ActInfiniteList
            key={query}
            initial={page.items}
            total={page.total}
            query={query}
          />
        )}
      </section>
    </div>
  );
}

function ActsFallback() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_1fr]">
      <Skeleton className="h-10 lg:h-96" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-32" />
        <ActListSkeleton />
      </div>
    </div>
  );
}

export default async function ActsPage({
  searchParams,
}: PageProps<"/[locale]/acts">) {
  const t = await getTranslations("Acts");
  return (
    <>
      <PageHeader
        title={t("title")}
        lead={t(process.env.DATA_SOURCE === "pg" ? "leadFull" : "lead")}
      />
      <Suspense fallback={<ActsFallback />}>
        <ActsContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}
