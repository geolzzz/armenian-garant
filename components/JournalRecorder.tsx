"use client";

import { useEffect } from "react";
import {
  record,
  type JournalDoc,
  type JournalQuery,
} from "@/lib/client/journal";

/** Writes one entry to the work journal when the page shows (renders nothing). */
export default function JournalRecorder(
  props: Omit<JournalDoc, "at"> | Omit<JournalQuery, "at">,
) {
  const key = JSON.stringify(props);
  useEffect(() => {
    record(JSON.parse(key));
  }, [key]);
  return null;
}
