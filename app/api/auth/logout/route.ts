import type { NextRequest } from "next/server";
import { endSession } from "@/lib/auth/core";
import { accountsEnabled, clearSessionCookie, sameOrigin, sessionId } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return Response.json({ ok: false }, { status: 403 });
  if (accountsEnabled()) await endSession(await sessionId());
  await clearSessionCookie();
  return Response.json({ ok: true });
}
