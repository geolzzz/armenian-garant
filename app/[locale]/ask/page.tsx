import { getTranslations } from "next-intl/server";
import StubPage from "@/components/StubPage";

export default async function AskPage() {
  const t = await getTranslations("Ask");
  return <StubPage title={t("title")} />;
}
