import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { MAX_KEYS, MAX_VALUE_CHARS, isSyncedKey, mergeValues } from "./store-keys";

// Step 15, stage 4: accounts without passwords. A login link carries a one-time token (15 min);
// opening it and pressing "Log in" creates a session (30 days). Only hashes of tokens and session
// ids are stored. Every function takes ids from the session, never from the request body.

export type Role = "user" | "editor" | "admin";
export interface User {
  id: string;
  email: string;
  role: Role;
  storeImported: boolean;
}

import { SESSION_DAYS, TOKEN_MINUTES } from "./limits";

export { SESSION_DAYS, TOKEN_MINUTES };
const TOKENS_PER_HOUR = 5;
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,63}$/;

const hash = (secret: string) => createHash("sha256").update(secret).digest();
const secret = () => randomBytes(32).toString("base64url");

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

/** A path on this site to return to after login, or null. */
export function safeNext(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  return /^\/[^/\\]/.test(raw) && !/[\s\0]/.test(raw) ? raw : null;
}

export const signupOpen = () => process.env.AUTH_SIGNUP !== "closed";

export async function audit(userId: string | null, action: string, target?: string) {
  await db().query("INSERT INTO audit_log (user_id, action, target) VALUES ($1, $2, $3)", [
    userId,
    action,
    target ?? null,
  ]);
}

/**
 * A login token for the address, or null when none may be issued: registration is closed and
 * there is no such account, the account is disabled, or too many links were asked for in an hour.
 * The caller answers the same way in every case, so the form does not reveal who has an account.
 */
export async function issueLoginToken(email: string, next: string | null): Promise<string | null> {
  const { rows } = await db().query<{ exists: boolean; disabled: boolean; recent: number }>(
    `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1) AS exists,
            EXISTS (SELECT 1 FROM users WHERE email = $1 AND disabled_at IS NOT NULL) AS disabled,
            (SELECT count(*)::int FROM login_tokens
              WHERE email = $1 AND created_at > now() - interval '1 hour') AS recent`,
    [email],
  );
  const r = rows[0];
  if (r.disabled || r.recent >= TOKENS_PER_HOUR || (!r.exists && !signupOpen())) return null;
  const token = secret();
  await db().query(
    `INSERT INTO login_tokens (token_hash, email, expires_at, next)
     VALUES ($1, $2, now() + make_interval(mins => $3), $4)`,
    [hash(token), email, TOKEN_MINUTES, next],
  );
  return token;
}

/** Spends a login token: the account (created on first login if registration is open) and a session. */
export async function redeemLoginToken(
  token: string,
): Promise<{ user: User; session: string; next: string | null; firstLogin: boolean } | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    const t = await client.query<{ email: string; next: string | null }>(
      `UPDATE login_tokens SET used_at = now()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING email, next`,
      [hash(token)],
    );
    if (!t.rows.length) {
      await client.query("ROLLBACK");
      return null;
    }
    const { email, next } = t.rows[0];
    let u = await client.query<{ id: string; role: Role; disabled_at: Date | null; last_login_at: Date | null; store_imported_at: Date | null }>(
      "SELECT id, role, disabled_at, last_login_at, store_imported_at FROM users WHERE email = $1",
      [email],
    );
    if (!u.rows.length) {
      if (!signupOpen()) {
        await client.query("ROLLBACK");
        return null;
      }
      u = await client.query(
        "INSERT INTO users (email) VALUES ($1) RETURNING id, role, disabled_at, last_login_at, store_imported_at",
        [email],
      );
    }
    const row = u.rows[0];
    if (row.disabled_at) {
      await client.query("ROLLBACK");
      return null;
    }
    const session = secret();
    await client.query(
      `INSERT INTO sessions (id_hash, user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [hash(session), row.id, SESSION_DAYS],
    );
    await client.query("UPDATE users SET last_login_at = now() WHERE id = $1", [row.id]);
    await client.query("INSERT INTO audit_log (user_id, action) VALUES ($1, 'login')", [row.id]);
    await client.query("COMMIT");
    return {
      user: { id: row.id, email, role: row.role, storeImported: Boolean(row.store_imported_at) },
      session,
      next,
      firstLogin: !row.last_login_at,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function userBySession(session: string | undefined): Promise<User | null> {
  if (!session || session.length > 100) return null;
  const { rows } = await db().query<{ id: string; email: string; role: Role; store_imported_at: Date | null }>(
    `UPDATE sessions s SET last_seen_at = now()
     FROM users u
     WHERE s.id_hash = $1 AND s.expires_at > now() AND u.id = s.user_id AND u.disabled_at IS NULL
     RETURNING u.id, u.email, u.role, u.store_imported_at`,
    [hash(session)],
  );
  const r = rows[0];
  return r ? { id: r.id, email: r.email, role: r.role, storeImported: Boolean(r.store_imported_at) } : null;
}

export async function endSession(session: string | undefined): Promise<void> {
  if (!session) return;
  const { rows } = await db().query<{ user_id: string }>(
    "DELETE FROM sessions WHERE id_hash = $1 RETURNING user_id",
    [hash(session)],
  );
  if (rows[0]) await audit(rows[0].user_id, "logout");
}

// --- the account's copy of the browser stores ---

export async function readStore(userId: string): Promise<Record<string, unknown>> {
  const { rows } = await db().query<{ key: string; value: unknown }>(
    "SELECT key, value FROM user_store WHERE user_id = $1",
    [userId],
  );
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Checks a batch from the browser: synced keys, sizes. Returns the reason it is refused, or null. */
export function storeProblem(values: unknown): string | null {
  if (typeof values !== "object" || values === null || Array.isArray(values)) return "values";
  const entries = Object.entries(values);
  if (entries.length > MAX_KEYS) return "too many keys";
  for (const [k, v] of entries) {
    if (!isSyncedKey(k)) return `key ${k.slice(0, 40)}`;
    if (JSON.stringify(v ?? null).length > MAX_VALUE_CHARS) return `value of ${k} too large`;
  }
  return null;
}

/** Writes values (null removes the key). */
export async function writeStore(userId: string, values: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(values);
  if (!keys.length) return;
  const del = keys.filter((k) => values[k] === null);
  const put = keys.filter((k) => values[k] !== null);
  if (del.length)
    await db().query("DELETE FROM user_store WHERE user_id = $1 AND key = ANY($2::text[])", [userId, del]);
  if (put.length)
    await db().query(
      `INSERT INTO user_store (user_id, key, value)
       SELECT $1, k, v FROM unnest($2::text[], $3::jsonb[]) AS x(k, v)
       ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [userId, put, put.map((k) => JSON.stringify(values[k]))],
    );
  const { rows } = await db().query<{ n: number }>(
    "SELECT count(*)::int AS n FROM user_store WHERE user_id = $1",
    [userId],
  );
  if (rows[0].n > MAX_KEYS) throw new Error("store limit");
}

/**
 * First login: the browser's stores are merged into the account once. Later logins (another
 * browser) take the account's copy as it is, so the merge never runs twice for one account.
 */
export async function importStore(
  userId: string,
  browser: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const claimed = await db().query(
    "UPDATE users SET store_imported_at = now() WHERE id = $1 AND store_imported_at IS NULL RETURNING id",
    [userId],
  );
  const account = await readStore(userId);
  if (!claimed.rows.length) return account;
  const merged: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(account), ...Object.keys(browser)])) {
    const v = mergeValues(account[k], browser[k]);
    if (v !== undefined && v !== null) merged[k] = v;
  }
  const problem = storeProblem(merged);
  if (problem) throw new Error(`merged store refused: ${problem}`);
  await writeStore(userId, merged);
  await audit(userId, "store_import", String(Object.keys(browser).length));
  return merged;
}
