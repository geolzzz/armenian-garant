import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import TranslateForm from "@/components/translate/TranslateForm";
import Skeleton from "@/components/ui/Skeleton";
import { aiConfigured } from "@/lib/ai/client";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Translate");
  return { title: t("title") };
}

/** The model setup is read per request: the page is built before the key is set. */
async function Body() {
  await connection();
  const t = await getTranslations("Translate");
  return aiConfigured("translate") ? (
    <TranslateForm />
  ) : (
    <EmptyState title={t("errorNotConfigured")} />
  );
}

export default async function TranslatePage() {
  const t = await getTranslations("Translate");
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("title")} lead={t("lead")} />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Body />
      </Suspense>
    </div>
  );
}
