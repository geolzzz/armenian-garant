import "server-only";

import { revalidateTag } from "next/cache";
import { DATA_TAG } from "./index";
import { resetFileCaches } from "./file-source";

// After the daily update (scripts/worker/daily.py): cached data is marked stale, and pages refetch
// it as they are visited. With workingSet the in-memory search engine, the backlinks and the file
// caches are dropped as well and rebuilt on the next request that needs them.
export function refreshCaches(workingSet: boolean) {
  revalidateTag(DATA_TAG, "max");
  const g = globalThis as {
    __acts?: Map<number, unknown>;
    __searchEngine?: unknown;
    __backlinks?: unknown;
  };
  g.__acts?.clear();
  if (workingSet) {
    g.__searchEngine = undefined;
    g.__backlinks = undefined;
    resetFileCaches();
  }
}
