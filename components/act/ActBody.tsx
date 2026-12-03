// The act's text: the first chunk comes with the page, the rest is fetched by ActChunks.
import { getLocale, getTranslations } from "next-intl/server";
import { actHtmlChunks } from "@/lib/act-html";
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
  const chunks = actHtmlChunks(act, xref, locale, {
    repealed: t("repealed"),
    annexes: t("annexes"),
    onArlis: t("onArlis"),
  });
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
