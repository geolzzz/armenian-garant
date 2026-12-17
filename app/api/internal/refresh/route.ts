import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { refreshCaches } from "@/lib/data/refresh";

// Called by the daily update (scripts/worker/daily.py) once new editions are in the database.
// Only with the shared secret WORKER_TOKEN; without it set, the route does not exist.
function authorised(header: string | null): boolean {
  const token = process.env.WORKER_TOKEN;
  if (!token || token.length < 24 || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!authorised(request.headers.get("authorization")))
    return new Response("Not found", { status: 404 });
  let workingSet = false;
  try {
    workingSet = (await request.json()).workingSet === true;
  } catch {
    // no body: data only
  }
  refreshCaches(workingSet);
  return Response.json({ ok: true, workingSet });
}
