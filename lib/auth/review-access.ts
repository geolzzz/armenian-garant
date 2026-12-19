import "server-only";

import { headers } from "next/headers";
import { audit, type User } from "./core";
import { accountsEnabled, canReview, currentUser, sameOrigin } from "./session";

// Who may use the editors' pages (/admin/review and /api/admin/*): users with the role editor or
// admin. Without a database (the file prototype) there are no accounts; then, as before, the pages
// open only with ADMIN_REVIEW=1 and only on this machine.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export type ReviewAccess =
  | { ok: true; user: User | null }
  | { ok: false; reason: "login" | "forbidden" | "off" };

export async function reviewAccess(): Promise<ReviewAccess> {
  if (accountsEnabled()) {
    const user = await currentUser();
    if (!user) return { ok: false, reason: "login" };
    return canReview(user) ? { ok: true, user } : { ok: false, reason: "forbidden" };
  }
  const host = (await headers()).get("host") ?? "";
  return process.env.ADMIN_REVIEW === "1" && LOCAL.test(host)
    ? { ok: true, user: null }
    : { ok: false, reason: "off" };
}

/**
 * For the API routes: the reviewer's name to record (the account's address, or the name typed in
 * the form in the file prototype), or the response to send.
 */
export async function reviewerFor(
  request: Request,
  typed: string,
): Promise<{ reviewer: string; user: User | null } | { error: Response }> {
  const a = await reviewAccess();
  if (!a.ok)
    return {
      error:
        a.reason === "login"
          ? Response.json({ error: "login required" }, { status: 401 })
          : new Response("Not found", { status: 404 }),
    };
  if (a.user && !sameOrigin(request)) return { error: Response.json({ ok: false }, { status: 403 }) };
  const reviewer = a.user?.email ?? typed;
  if (!reviewer) return { error: Response.json({ ok: false }, { status: 400 }) };
  return { reviewer, user: a.user };
}

export async function auditReview(user: User | null, action: string, target: string) {
  if (user) await audit(user.id, action, target.slice(0, 200));
}
