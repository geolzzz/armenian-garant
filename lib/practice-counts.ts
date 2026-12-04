import "server-only";

import { getPracticeByAct } from "./data";
import type { Act } from "./data/types";
import { practiceActId } from "./practice";

/** Article number -> number of decisions citing it, for the counters under article titles. */
export async function practiceCounts(act: Act): Promise<Map<string, number>> {
  const byArt = await getPracticeByAct(practiceActId(act));
  return new Map(
    Object.entries(byArt).map(([art, list]) => [
      art,
      new Set(list.map((e) => e.id)).size,
    ]),
  );
}
