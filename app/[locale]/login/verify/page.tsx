import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import VerifyLogin from "@/components/account/VerifyLogin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Account");
  return { title: t("verifyTitle"), robots: { index: false }, referrer: "no-referrer" };
}

export default async function VerifyPage() {
  const t = await getTranslations("Account");
  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <PageHeader title={t("verifyTitle")} />
      <VerifyLogin />
    </div>
  );
}
