import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import AskChat from "@/components/ask/AskChat";
import PageHeader from "@/components/PageHeader";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Ask");
  return { title: t("title") };
}

export default async function AskPage() {
  const t = await getTranslations("Ask");
  const examples = [t("example1"), t("example2"), t("example3")];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("title")} lead={t("lead")} />
      <AskChat examples={examples} />
      <p className="text-muted text-xs">{t("disclaimer")}</p>
    </div>
  );
}
