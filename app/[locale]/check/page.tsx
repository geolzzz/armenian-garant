import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import { Link } from "@/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Check");
  return { title: t("title") };
}

/** Placeholder until step 13 (document check) is built. */
export default async function CheckPage() {
  const t = await getTranslations("Check");
  const points = [t("point1"), t("point2"), t("point3")];
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("title")} lead={t("lead")} />
      <ul className="border-fg flex flex-col border-t-2">
        {points.map((p) => (
          <li key={p} className="border-border border-b py-3">
            {p}
          </li>
        ))}
      </ul>
      <p className="text-muted">{t("soon")}</p>
      <Link
        href="/ask"
        className="text-primary self-start font-medium hover:underline"
      >
        {t("meanwhile")}
      </Link>
    </div>
  );
}
