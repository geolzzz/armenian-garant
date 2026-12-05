import type { NextRequest } from "next/server";
import { filtersFromParams, PAGE_SIZE } from "@/lib/acts-query";
import { getActList } from "@/lib/data";

/** Next page of the act list for infinite scroll: /api/acts?{filters}&offset=N */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const result = await getActList({
    ...filtersFromParams(params),
    offset,
    limit: PAGE_SIZE,
  });
  return Response.json(result);
}
