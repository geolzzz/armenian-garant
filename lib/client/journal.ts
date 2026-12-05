"use client";

// "Work journal": documents opened and queries asked, newest first, kept in the browser until
// accounts arrive (step 15). The header menu and /journal read it.
import type { TitleSet } from "@/components/titles";
import { readStore, useStore, writeStore } from "./local-store";

export interface JournalDoc {
  kind: "doc";
  id: number;
  title: string;
  /** Titles in three languages, so the journal follows the interface language (B1). */
  titles?: TitleSet;
  number: string | null;
  lang: string;
  at: string;
}
export interface JournalQuery {
  kind: "search" | "ask";
  q: string;
  at: string;
}
export type JournalEntry = JournalDoc | JournalQuery;

const KEY = "journal";
const MAX = 200;
const EMPTY: JournalEntry[] = [];

export const useJournal = () => useStore<JournalEntry[]>(KEY, EMPTY);

const same = (a: JournalEntry, b: JournalEntry) =>
  a.kind === b.kind &&
  (a.kind === "doc"
    ? a.id === (b as JournalDoc).id
    : a.q === (b as JournalQuery).q);

/** Puts an entry on top (a repeat moves up instead of piling up). */
export function record(
  entry: Omit<JournalDoc, "at"> | Omit<JournalQuery, "at">,
) {
  const e = { ...entry, at: new Date().toISOString() } as JournalEntry;
  const list = readStore<JournalEntry[]>(KEY, EMPTY).filter((x) => !same(x, e));
  writeStore(KEY, [e, ...list].slice(0, MAX));
}

export function clearJournal(kind?: JournalEntry["kind"][]) {
  writeStore(
    KEY,
    kind
      ? readStore<JournalEntry[]>(KEY, EMPTY).filter(
          (x) => !kind.includes(x.kind),
        )
      : [],
  );
}
