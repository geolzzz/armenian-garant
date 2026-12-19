import type { NextRequest } from "next/server";
import { getAct } from "@/lib/data";
import { mentionsOf } from "@/lib/xref/backlinks";

const LIMIT = 200;

/** Where an article of the act is cited, in this act and in the rest of the working set. */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/acts/[id]/mentions">,
) {
  const { id } = await ctx.params;
  const article = request.nextUrl.searchParams.get("article") ?? "";
  if (!/^\d+(?:\.\d+)*$/.test(article))
    return Response.json({ error: "article" }, { status: 400 });
  const act = await getAct(Number(id));
  if (!act) return Response.json({ error: "not found" }, { status: 404 });
  const { inThisAct, inOtherActs } = await mentionsOf(
    act.arlis_id,
    article,
    act.lang,
  );
  return Response.json(
    {
      total: inThisAct.length + inOtherActs.length,
      inThisAct: inThisAct.slice(0, LIMIT),
      inOtherActs: inOtherActs.slice(0, LIMIT),
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
