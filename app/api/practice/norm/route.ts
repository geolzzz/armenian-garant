import type { NextRequest } from "next/server";
import { getPractice } from "@/lib/data";
import { parseAddress } from "@/lib/data/address";

/** Decisions citing a norm (the article panel of the act card). */
export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address") ?? "";
  if (!parseAddress(address))
    return Response.json({ error: "bad address" }, { status: 400 });
  const hits = await getPractice(address);
  return Response.json(
    { total: hits.length, hits: hits.slice(0, 40) },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
