"use client";

// The account in the browser (step 15, stage 4): who is logged in, and the sync of the stores in
// lib/auth/store-keys.ts with the account. On every page load the account's copy replaces the
// local one; the first login merges the browser's stores into the account once. Local writes are
// sent to the account in batches. Logging out removes the synced keys from this browser.
import { useSyncExternalStore } from "react";
import { isSyncedKey } from "@/lib/auth/store-keys";
import { readStore, setLocal, setWriteHook, storedKeys } from "./local-store";

export type Role = "user" | "editor" | "admin";
export interface AccountState {
  /** Still asking the server. */
  loading: boolean;
  /** Login is offered on this server (a database and a mail service are configured). */
  enabled: boolean;
  user: { email: string; role: Role } | null;
  /** The last sync with the account failed (shown as a hint, changes stay in this browser). */
  syncFailed: boolean;
}

let state: AccountState = { loading: true, enabled: false, user: null, syncFailed: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<AccountState>) => {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
};
const SERVER_STATE: AccountState = state;

export function useAccount(): AccountState {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
    () => SERVER_STATE,
  );
}

const pending = new Map<string, unknown>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  if (!pending.size) return;
  const values = Object.fromEntries(pending);
  pending.clear();
  try {
    const r = await fetch("/api/me/store", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ values }),
      keepalive: true,
    });
    set({ syncFailed: !r.ok });
  } catch {
    // offline: try again with the next change
    for (const [k, v] of Object.entries(values)) if (!pending.has(k)) pending.set(k, v);
    set({ syncFailed: true });
  }
}

function queue(key: string, value: unknown) {
  if (!isSyncedKey(key)) return;
  pending.set(key, value ?? null);
  timer ??= setTimeout(flush, 1500);
}

const localSynced = () =>
  Object.fromEntries(
    storedKeys()
      .filter(isSyncedKey)
      .map((k) => [k, readStore<unknown>(k, null)])
      .filter(([, v]) => v !== null),
  );

function applyAccount(values: Record<string, unknown>) {
  for (const k of storedKeys()) if (isSyncedKey(k) && !(k in values)) setLocal(k, null);
  for (const [k, v] of Object.entries(values)) setLocal(k, v);
}

let started = false;

/** Runs once per page load (components/AccountSync.tsx). */
export async function startAccount() {
  if (started) return;
  started = true;
  try {
    const me = await (await fetch("/api/me", { cache: "no-store" })).json();
    set({ loading: false, enabled: Boolean(me.enabled), user: me.user ?? null });
    if (!me.user) return;
    const r = me.user.storeImported
      ? await fetch("/api/me/store", { cache: "no-store" })
      : await fetch("/api/me/store/import", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ values: localSynced() }),
        });
    if (!r.ok) throw new Error(String(r.status));
    applyAccount((await r.json()).values ?? {});
    setWriteHook(queue);
    window.addEventListener("pagehide", () => void flush());
  } catch {
    set({ loading: false, syncFailed: true });
  }
}

export async function logout() {
  await flush();
  setWriteHook(null);
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  // the account's data does not stay on a shared computer
  for (const k of storedKeys()) if (isSyncedKey(k)) setLocal(k, null);
  set({ user: null });
}
