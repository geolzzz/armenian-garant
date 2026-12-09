import type { NextRequest } from "next/server";
import { clientIp, limited } from "@/lib/ai/rate-limit";
import { redeemLoginToken } from "@/lib/auth/core";
import { accountsEnabled, sameOrigin, setSessionCookie } from "@/lib/auth/session";

/**
 * Spends a login token and opens a session. The link itself opens a page with a button that calls
 * this: mail scanners that follow links do not use up the token, and the token travels in the URL
 * fragment, which never reaches server logs.
 */
export async function POST(request: NextRequest) {
  if (!accountsEnabled()) return Response.json({ ok: false }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ ok: false }, { status: 403 });
  if (limited("login-verify", clientIp(request.headers), 30))
    return Response.json({ ok: false }, { status: 429 });
  let token: unknown;
  try {
    token = (await request.json()).token;
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const r = typeof token === "string" ? await redeemLoginToken(token) : null;
  if (!r) return Response.json({ ok: false, error: "expired" }, { status: 400 });
  await setSessionCookie(r.session);
  return Response.json({ ok: true, next: r.next, firstLogin: r.firstLogin });
}
