import { getTranslations } from "next-intl/server";
import StubPage from "@/components/StubPage";
import { getActList } from "@/lib/data";

export default async function HomePage() {
  const t = await getTranslations("Home");
  const { total } = await getActList({ limit: 0 });
  return (
    <StubPage title={t("title")}>
      <p>{t("actsLoaded", { count: total })}</p>
    </StubPage>
  );
}
