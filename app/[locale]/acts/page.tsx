import { getTranslations } from "next-intl/server";
import StubPage from "@/components/StubPage";
import { Link } from "@/i18n/navigation";
import { getActList } from "@/lib/data";

export default async function ActsPage() {
  const t = await getTranslations("Acts");
  const { items } = await getActList();
  return (
    <StubPage title={t("title")}>
      {items.length === 0 ? (
        <p>{t("empty")}</p>
      ) : (
        <ul className="list-disc pl-5">
          {items.map((act) => (
            <li key={act.arlis_id}>
              <Link href={`/acts/${act.arlis_id}`} className="hover:underline">
                {act.number} — {act.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StubPage>
  );
}
