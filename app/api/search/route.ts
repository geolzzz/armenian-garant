import type { NextRequest } from "next/server";
import { search } from "@/lib/search";
import { searchParamsFrom } from "@/lib/search/params";

export async function GET(request: NextRequest) {
  const params = searchParamsFrom(request.nextUrl.searchParams);
  if (!params.q)
    return Response.json({ error: "q is required" }, { status: 400 });
  return Response.json(await search(params));
}
