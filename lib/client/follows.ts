"use client";

// Subscriptions of monitoring (step 14), kept in this browser until accounts arrive (step 15).
import { NO_FOLLOWS, type Follows } from "@/lib/monitoring/match";
import { readStore, useStore, writeStore } from "./local-store";

const KEY = "follows";

export const useFollows = () => useStore<Follows>(KEY, NO_FOLLOWS);

type Kind = keyof Follows;

export function isFollowed(
  f: Follows,
  kind: Kind,
  value: string | number,
): boolean {
  return (f[kind] as (string | number)[]).includes(value);
}

export function toggleFollow(kind: Kind, value: string | number) {
  const f = { ...NO_FOLLOWS, ...readStore<Follows>(KEY, NO_FOLLOWS) };
  const list = f[kind] as (string | number)[];
  writeStore<Follows>(KEY, {
    ...f,
    [kind]: list.includes(value)
      ? list.filter((x) => x !== value)
      : [...list, value],
  });
}
