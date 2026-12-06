import { getTranslations } from "next-intl/server";
import { getExplained, getExplainedForEdition } from "@/lib/data";
import type { ExplainedChange, Lang } from "@/lib/data/types";
import ChangeCard from "./ChangeCard";
import { TechnicalList } from "./TechnicalList";

/**
 * Step 18. Under the edition line of an act: «Что изменилось в этой редакции», the explained
 * changes of the articles this edition amended, technical edits folded away.
 */
export default async function EditionChanges({
  editionId,
  locale,
}: {
  editionId: number;
  locale: Lang;
}) {
  const rows = await getExplainedForEdition(editionId);
  if (!rows.length) return null;
  const t = await getTranslations({ locale, namespace: "Explained" });
  const explained = rows.filter((r) => r.class !== "technical");
  const technical = rows.filter((r) => r.class === "technical");
  const cards = (
    await Promise.all(explained.map((r) => getExplained(r.id)))
  ).filter((c): c is ExplainedChange => !!c);
  return (
    <details
      data-print-hide
      className="border-changed bg-changed-soft group border-l-4 px-4 py-2"
    >
      <summary className="cursor-pointer py-1 text-sm">
        <span className="font-semibold">{t("blockTitle")}</span>{" "}
        <span className="text-muted">
          {t("blockLead", { count: cards.length, tech: technical.length })}
        </span>
      </summary>
      <div className="flex max-w-[52rem] flex-col gap-6 py-3">
        {cards.map((c) => (
          <ChangeCard key={c.id} card={c} headingLevel={3} />
        ))}
        {technical.length > 0 && <TechnicalList rows={technical} />}
      </div>
    </details>
  );
}
