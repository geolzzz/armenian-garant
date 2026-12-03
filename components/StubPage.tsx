import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

export default async function StubPage({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  const t = await getTranslations("Stub");
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
      <p className="text-sm opacity-70">{t("inProgress")}</p>
    </section>
  );
}
