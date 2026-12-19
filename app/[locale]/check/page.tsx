import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import CheckTool from "@/components/check/CheckTool";
import RiskTool from "@/components/check/RiskTool";
import PageHeader from "@/components/PageHeader";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";

type Props = PageProps<"/[locale]/check">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Check");
  return { title: t("title") };
}

async function Body({ searchParams }: { searchParams: Props["searchParams"] }) {
  const [t, tr, sp] = await Promise.all([
    getTranslations("Check"),
    getTranslations("Risks"),
    searchParams,
  ]);
  const tab = sp.tab === "risks" ? "risks" : "refs";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        lead={tab === "risks" ? tr("risksLead") : t("lead")}
      />
      <nav
        aria-label={t("title")}
        className="border-border flex gap-1 border-b"
      >
        {(["refs", "risks"] as const).map((k) => (
          <Link
            key={k}
            href={k === "risks" ? "/check?tab=risks" : "/check"}
            aria-current={tab === k ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              tab === k
                ? "border-primary font-semibold"
                : "text-muted hover:text-fg border-transparent",
            )}
          >
            {k === "risks" ? tr("tabRisks") : tr("tabRefs")}
          </Link>
        ))}
      </nav>
      {tab === "risks" ? <RiskTool /> : <CheckTool />}
    </div>
  );
}

/** Step 13: the references to RA law in a document; step 17: the contract's risks. */
export default function CheckPage(props: Props) {
  return (
    <Suspense>
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}
