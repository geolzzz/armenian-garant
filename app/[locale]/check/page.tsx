import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import CheckTool from "@/components/check/CheckTool";
import PageHeader from "@/components/PageHeader";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Check");
  return { title: t("title") };
}

/** Step 13: check the references to RA law in a client's document. */
export default async function CheckPage() {
  const t = await getTranslations("Check");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} lead={t("lead")} />
      <CheckTool />
    </div>
  );
}
