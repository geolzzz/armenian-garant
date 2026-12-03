import { getTranslations } from "next-intl/server";
import StubPage from "@/components/StubPage";

export default async function SearchPage() {
  const t = await getTranslations("Search");
  return <StubPage title={t("title")} />;
}
