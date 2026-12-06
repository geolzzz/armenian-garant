"use client";

// Small stores kept in the browser (localStorage) until accounts arrive (step 15): marks,
// bookmarks, the reading history. Each is a JSON value under one key, read with
// useSyncExternalStore; private browsing or a full disk just leaves the value in memory.
import { useSyncExternalStore } from "react";

const listeners = new Map<string, Set<() => void>>();
const memory = new Map<string, string>();
const snapshots = new Map<string, { raw: string | null; value: unknown }>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

export function readStore<T>(key: string, fallback: T): T {
  const raw = readRaw(key);
  const hit = snapshots.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  if (raw)
    try {
      value = JSON.parse(raw) as T;
    } catch {
      value = fallback;
    }
  snapshots.set(key, { raw, value });
  return value;
}

export function writeStore<T>(key: string, value: T) {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    localStorage.setItem(key, raw);
  } catch {
    // quota or private mode: the in-memory copy serves this tab
  }
  listeners.get(key)?.forEach((f) => f());
}

function subscribe(key: string, f: () => void) {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(f);
  const onStorage = (e: StorageEvent) => e.key === key && f();
  window.addEventListener("storage", onStorage);
  return () => {
    set!.delete(f);
    window.removeEventListener("storage", onStorage);
  };
}

/** A stored value; the server render and the first client render see `fallback`. */
export function useStore<T>(key: string, fallback: T): T {
  return useSyncExternalStore(
    (f) => subscribe(key, f),
    () => readStore(key, fallback),
    () => fallback,
  );
}
