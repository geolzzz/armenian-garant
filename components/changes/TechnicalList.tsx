"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { ExplainedRow, Lang } from "@/lib/data/types";
import { unitAnchor } from "./ChangeCard";

/** Technical edits, folded: one line each (step 18). */
export function TechnicalList({ rows, showAct = false }: { rows: ExplainedRow[]; showAct?: boolean }) {
  const t = useTranslations("Explained");
  const locale = useLocale() as Lang;
  return (
    <details>
      <summary className="text-muted cursor-pointer text-sm font-medium">
        {t("technicalList")} ({rows.length})
      </summary>
      <ul className="mt-2 flex flex-col text-sm">
        {rows.map((r) => (
          <li key={r.id} className="border-border flex flex-wrap gap-x-2 border-b py-1.5">
            <Link
              href={`/acts/${r.edition_id}#${unitAnchor(`art${r.article}`)}`}
              className="text-primary num font-medium hover:underline"
            >
              {showAct && `${t(`code_${r.code ?? "other"}`)}, `}
              {t("art", { n: r.article })}
            </Link>
            <span className="text-muted">{r.technical_line?.[locale]}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
