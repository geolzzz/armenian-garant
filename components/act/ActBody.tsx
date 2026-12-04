// The act's text: the first chunk comes with the page, the rest is fetched by ActChunks.
import { connection } from "next/server";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { actHtmlChunks, actHtmlLabels } from "@/lib/act-html";
import { citationCounts } from "@/lib/xref/backlinks";
import { decisionIndex, practiceCounts } from "@/lib/practice-counts";
import type { Act } from "@/lib/data/types";
import type { XrefContext } from "@/lib/xref/resolve";
import ActChunks from "./ActChunks";
import HashLand from "./HashLand";

export default async function ActBody({
  act,
  xref,
}: {
  act: Act;
  xref: XrefContext;
}) {
  const t = await getTranslations("Act");
  const locale = await getLocale();
  await connection(); // "today" below decides which adopted changes are still ahead
  const messages = await getMessages();
  const chunks = actHtmlChunks(
    act,
    xref,
    locale,
    actHtmlLabels(messages.Act as Record<string, unknown>),
    {
      citations: await citationCounts(act.arlis_id),
      practice: await practiceCounts(act),
      decisions: await decisionIndex(),
      today: new Date().toISOString().slice(0, 10),
    },
  );
  const empty =
    act.structure.length === 0 &&
    act.parts.length === 0 &&
    act.annexes.length === 0;

  return (
    <div id="act-text" lang={act.lang} className="prose-law">
      {empty ? (
        <p className="text-muted font-sans">{t("noText")}</p>
      ) : (
        // Built by lib/act-html.ts from our own data, every text escaped there.
        <div data-chunk="0" dangerouslySetInnerHTML={{ __html: chunks[0] }} />
      )}
      <HashLand />
      {chunks.length > 1 && (
        <ActChunks actId={act.arlis_id} count={chunks.length} />
      )}
    </div>
  );
}
