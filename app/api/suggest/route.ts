import type { NextRequest } from "next/server";
import { getSearchEngine } from "@/lib/search";

/** Autocomplete for the search box: a recognised reference first, then acts and articles. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 200);
  const l = request.nextUrl.searchParams.get("locale");
  const locale = l === "ru" || l === "en" ? l : "hy";
  const engine = await getSearchEngine();
  return Response.json(engine.suggest(q, locale));
}
