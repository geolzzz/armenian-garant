// Browser stores (lib/client/local-store.ts) that follow the account once the user logs in.
// The same list is checked by the database (db/migrations/0006_accounts.sql).
export const SYNCED_KEY = /^(profile|bookmarks|follows|journal|votes|lawScale|marks:[0-9]{1,9})$/;

export const isSyncedKey = (key: string) => SYNCED_KEY.test(key);

/** Largest JSON value kept for one key, in characters. */
export const MAX_VALUE_CHARS = 200_000;
/** Most keys one account keeps (marks are one key per act). */
export const MAX_KEYS = 2_000;

type Item = Record<string, unknown>;
const isItem = (x: unknown): x is Item => typeof x === "object" && x !== null && !Array.isArray(x);

function identity(x: unknown): string {
  if (!isItem(x)) return JSON.stringify(x);
  if (x.id !== undefined) return `id:${x.kind ?? ""}:${String(x.id)}`;
  if (typeof x.q === "string") return `q:${x.kind ?? ""}:${x.q}`;
  return JSON.stringify(Object.entries(x).filter(([k]) => k !== "at"));
}

/**
 * Merges the browser's value into the account's at first login. Lists are joined without repeats
 * (newest first when items carry `at`); objects are merged key by key with the account winning;
 * other values: the account's, if it has one.
 */
export function mergeValues(account: unknown, browser: unknown): unknown {
  if (account === undefined || account === null) return browser;
  if (browser === undefined || browser === null) return account;
  if (Array.isArray(account) && Array.isArray(browser)) {
    const seen = new Set<string>();
    const out: unknown[] = [];
    for (const x of [...account, ...browser]) {
      const id = identity(x);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(x);
    }
    if (out.every((x) => isItem(x) && typeof x.at === "string"))
      out.sort((a, b) => String((b as Item).at).localeCompare(String((a as Item).at)));
    return out;
  }
  if (isItem(account) && isItem(browser)) return { ...browser, ...account };
  return account;
}
