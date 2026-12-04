import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import PageHeader from "@/components/PageHeader";
import JournalView from "@/components/journal/JournalView";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Journal");
  return { title: t("title") };
}

async function Body({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/journal">["searchParams"];
}) {
  const tab = (await searchParams).tab;
  return (
    <JournalView
      key={String(tab)}
      initial={(typeof tab === "string" ? tab : "all") as never}
    />
  );
}

export default async function JournalPage(
  props: PageProps<"/[locale]/journal">,
) {
  const t = await getTranslations("Journal");
  return (
    <div className="mx-auto flex max-w-4xl flex-col">
      <PageHeader title={t("title")} lead={t("lead")} />
      <Suspense>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
