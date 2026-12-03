import { getTranslations } from "next-intl/server";
import StubPage from "@/components/StubPage";

export default async function FaqPage() {
  const t = await getTranslations("Faq");
  return <StubPage title={t("title")} />;
}
