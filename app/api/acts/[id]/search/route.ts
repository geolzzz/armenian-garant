import type { NextRequest } from "next/server";
import { getSearchEngine } from "@/lib/search";

/** Words search inside one act (number jumps are handled in the browser). */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/acts/[id]/search">,
) {
  const { id } = await ctx.params;
  const actId = Number(id);
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 200);
  const scope =
    request.nextUrl.searchParams.get("scope") === "titles" ? "titles" : "all";
  if (!Number.isInteger(actId) || !q.trim())
    return Response.json({ hits: [], widened: false });
  const engine = await getSearchEngine();
  if (!engine.summary(actId))
    return Response.json({ error: "unknown act" }, { status: 404 });
  return Response.json(engine.inDocument(actId, q, scope));
}
