import "server-only";

import { cookies } from "next/headers";
import { hasDatabase } from "@/lib/db";
import { SESSION_DAYS, userBySession, type Role, type User } from "./core";

export const SESSION_COOKIE = "ag_session";

/** Accounts work when a database is configured. */
export const accountsEnabled = hasDatabase;

/** The logged-in user of this request, or null. */
export async function currentUser(): Promise<User | null> {
  if (!accountsEnabled()) return null;
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    return await userBySession(sid);
  } catch (err) {
    console.error("[auth] session check failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function sessionId(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function setSessionCookie(session: string) {
  (await cookies()).set(SESSION_COOKIE, session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.AUTH_INSECURE_COOKIE !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const canReview = (u: User | null) => u?.role === "editor" || u?.role === "admin";

/**
 * Requests that change something must come from this site's pages: the Origin header (sent by
 * browsers with every POST/PUT) has to name this host. Together with the SameSite cookie this
 * keeps other sites from acting in the user's name.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status });

/** The user if they have one of the roles; otherwise the response to send (401 or 403). */
export async function requireRole(
  roles: Role[],
): Promise<{ user: User; error?: undefined } | { user?: undefined; error: Response }> {
  const user = await currentUser();
  if (!user) return { error: json(401, { error: "login required" }) };
  if (!roles.includes(user.role)) return { error: json(403, { error: "forbidden" }) };
  return { user };
}
