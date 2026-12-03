import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ReviewBadge } from "@/components/badges";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import Card from "@/components/ui/Card";
import { ChatIcon } from "@/components/ui/icons";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Faq");
  return { title: t("title") };
}

// Frame for step 11: list of editorial answers with review status. None are published yet.
export default async function FaqPage() {
  const t = await getTranslations("Faq");
  const legend = [
    ["draft", t("legendDraft")],
    ["ai_checked", t("legendAi")],
    ["lawyer_approved", t("legendLawyer")],
  ] as const;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <PageHeader title={t("title")} lead={t("lead")} />
        <EmptyState icon={<ChatIcon />} title={t("empty")} />
      </div>
      <aside>
        <Card className="flex flex-col gap-4 p-5 lg:sticky lg:top-24">
          <h2 className="font-semibold">{t("legendTitle")}</h2>
          <ul className="flex flex-col gap-4">
            {legend.map(([status, text]) => (
              <li key={status} className="flex flex-col items-start gap-1.5">
                <ReviewBadge status={status} />
                <span className="text-muted text-sm">{text}</span>
              </li>
            ))}
          </ul>
          <p className="text-muted border-border border-t pt-3 text-xs">
            {t("editorial")}
          </p>
        </Card>
      </aside>
    </div>
  );
}
