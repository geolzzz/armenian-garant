import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Link } from "@/i18n/navigation";
import { getEditionHistory } from "@/lib/data";
import type { Act } from "@/lib/data/types";
import { formatDate } from "../format";
import EditionsPicker, { type EditionRow } from "./EditionsPicker";

const ARLIS = "https://www.arlis.am/hy/acts/";

/**
 * Editions of an act by year, newest first, with the act of each change. Editions whose text is
 * in the editions store (step 08) open here and can be compared; the others link to ARLIS.
 */
export default async function EditionsList({
  act,
  compact,
}: {
  act: Act;
  compact?: boolean;
}) {
  const t = await getTranslations("Act");
  const format = await getFormatter();
  const storeId = act.historic?.current_id ?? act.arlis_id;
  const history = await getEditionHistory(storeId);
  const stored = new Map(
    (history?.editions ?? []).filter((e) => e.available).map((e) => [e.id, e]),
  );
  await connection(); // "today" decides which editions are still ahead
  const today = new Date().toISOString().slice(0, 10);
  const list = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => b.date!.localeCompare(a.date!));
  if (!list.length)
    return (
      <p className="text-muted px-2 py-3 text-[13px]">{t("editionsNone")}</p>
    );
  const rows: EditionRow[] = list.map((e, i) => {
    const cid = e.consolidated_id;
    const current = !!e.current || cid === storeId;
    const inStore = !!cid && (stored.has(cid) || current);
    return {
      key: `${e.date}-${i}`,
      id: inStore ? cid : null,
      iso: e.date!,
      day: formatDate(format, e.date),
      num: e.changing_act?.replace(/^[\d.]+,\s*/, "").replace(/,$/, "") ?? null,
      changingHref: e.changing_act_id ? `${ARLIS}${e.changing_act_id}` : null,
      textHref: inStore ? `/acts/${cid}` : cid ? `${ARLIS}${cid}` : null,
      external: !inStore,
      current,
      shown: cid === act.arlis_id,
      future: e.date! > today && !current,
    };
  });
  // Coming editions on top, then the rest newest first.
  rows.sort((a, b) => Number(b.future) - Number(a.future));
  return (
    <div className="flex flex-col gap-3">
      <EditionsPicker storeId={storeId} rows={rows} compact={compact} />
      {!history && !compact && (
        <p className="text-muted px-2 text-xs">{t("editionsLater")}</p>
      )}
      {compact && (
        <Link
          href={`/acts/${act.arlis_id}?tab=about#editions`}
          className="text-primary px-2 text-xs hover:underline"
        >
          {t("editionsAll", { count: list.length })}
        </Link>
      )}
    </div>
  );
}
