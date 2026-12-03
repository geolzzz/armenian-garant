import "server-only";

// Model calls cost tokens; a simple per-address limit keeps a prototype from being drained by one
// client. In memory, per process; one bucket per feature.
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

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
