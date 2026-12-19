import "server-only";

// Model calls cost tokens; a limit per account (or per address for visitors who are not logged in)
// keeps the service from being drained by one client. In memory, per process; one bucket per feature.
const WINDOW_MS = 10 * 60_000;
const g = globalThis as { __aiHits?: Map<string, number[]> };

/** Records a call and tells whether the address is over the limit (perWindow 0 = no limit). */
export function limited(
  bucket: string,
  ip: string,
  perWindow: number,
): boolean {
  g.__aiHits ??= new Map();
  const key = `${bucket}|${ip}`;
  const now = Date.now();
  const hits = (g.__aiHits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  hits.push(now);
  g.__aiHits.set(key, hits);
  return perWindow > 0 && hits.length > perWindow;
}

/**
 * The client's address as our own proxy saw it: the last X-Forwarded-For entry (Caddy appends it).
 * Earlier entries come from the client and can be anything, so they are not used.
 */
export function clientIp(headers: Headers): string {
  const chain = headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return chain?.at(-1) || headers.get("x-real-ip") || "local";
}

/** Whom a limit counts: the account when logged in (step 15, stage 6), otherwise the address. */
export async function requester(headers: Headers): Promise<string> {
  const { currentUser } = await import("@/lib/auth/session");
  const user = await currentUser().catch(() => null);
  return user ? `user:${user.id}` : `ip:${clientIp(headers)}`;
}
