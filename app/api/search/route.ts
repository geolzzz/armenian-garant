import type { NextRequest } from "next/server";
import { getSearchEngine } from "@/lib/search";
import { searchParamsFrom } from "@/lib/search/params";

export async function GET(request: NextRequest) {
  const params = searchParamsFrom(request.nextUrl.searchParams);
  if (!params.q)
    return Response.json({ error: "q is required" }, { status: 400 });
  const engine = await getSearchEngine();
  return Response.json(engine.search(params));
}
