import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import PageHeader from "@/components/PageHeader";
import LoginForm from "@/components/account/LoginForm";
import { TOKEN_MINUTES } from "@/lib/auth/limits";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Account");
  return { title: t("loginTitle"), robots: { index: false } };
}

async function Form({ searchParams }: { searchParams: PageProps<"/[locale]/login">["searchParams"] }) {
  const next = (await searchParams).next;
  return <LoginForm next={typeof next === "string" ? next : undefined} minutes={TOKEN_MINUTES} />;
}

export default async function LoginPage(props: PageProps<"/[locale]/login">) {
  const t = await getTranslations("Account");
  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <PageHeader title={t("loginTitle")} lead={t("loginLead")} />
      <Suspense>
        <Form searchParams={props.searchParams} />
      </Suspense>
      <p className="text-muted mt-8 max-w-md text-sm">{t("syncedNote")}</p>
    </div>
  );
}
