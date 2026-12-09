import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import en from "@/messages/en.json";
import hy from "@/messages/hy.json";
import ru from "@/messages/ru.json";
import { actHtmlChunks, actHtmlLabels } from "@/lib/act-html";
import { citationCounts } from "@/lib/xref/backlinks";
import { decisionIndex, practiceCounts } from "@/lib/practice-counts";
import { getActOrEdition } from "@/lib/data";
import { xrefContext } from "@/lib/xref/context";

/** One chunk of an act's text as HTML (the page shows chunk 0 itself). */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/acts/[id]/html">,
) {
  const { id } = await ctx.params;
  const sp = request.nextUrl.searchParams;
  const chunk = Number(sp.get("chunk"));
  const asked = sp.get("locale");
  const locale =
    routing.locales.find((l) => l === asked) ?? routing.defaultLocale;
  const act = await getActOrEdition(Number(id));
  if (!act || !Number.isInteger(chunk) || chunk < 0)
    return new Response("Not found", { status: 404 });
  // next-intl's request config reads root params, which route handlers cannot use yet.
  const chunks = actHtmlChunks(
    act,
    await xrefContext(act),
    locale,
    actHtmlLabels({ hy, ru, en }[locale].Act),
    {
      citations: await citationCounts(act.arlis_id),
      practice: await practiceCounts(act),
      decisions: await decisionIndex(),
      today: new Date().toISOString().slice(0, 10),
    },
  );
  if (chunk >= chunks.length) return new Response("Not found", { status: 404 });
  return new Response(chunks[chunk], {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
