"use client";

import type { TitleSet } from "@/components/titles";
import { readStore, useStore, writeStore } from "./local-store";

/** A document saved to "Bookmarks" (header menu, step 02); kept in the browser for now. */
export interface Bookmark {
  id: number;
  title: string;
  titles?: TitleSet;
  number: string | null;
  lang: string;
  at: string;
}

const KEY = "bookmarks";
const EMPTY: Bookmark[] = [];

export const useBookmarks = () => useStore<Bookmark[]>(KEY, EMPTY);

export function toggleBookmark(b: Omit<Bookmark, "at">) {
  const list = readStore<Bookmark[]>(KEY, EMPTY);
  writeStore(
    KEY,
    list.some((x) => x.id === b.id)
      ? list.filter((x) => x.id !== b.id)
      : [{ ...b, at: new Date().toISOString() }, ...list].slice(0, 200),
  );
}

export function removeBookmark(id: number) {
  writeStore(
    KEY,
    readStore<Bookmark[]>(KEY, EMPTY).filter((x) => x.id !== id),
  );
}
