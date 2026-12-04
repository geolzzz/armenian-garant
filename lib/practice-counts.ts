import "server-only";

import { getPracticeByAct, getPracticeIndex } from "./data";
import type { Act } from "./data/types";
import { practiceActId } from "./practice";
import { buildDecisionIndex, type DecisionIndex } from "./xref/decisions";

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

const decisionIndexes = new WeakMap<object, DecisionIndex>();

/** Decision numbers and case numbers of the practice index, for links in texts. */
export async function decisionIndex(): Promise<DecisionIndex> {
  const items = await getPracticeIndex();
  let ix = decisionIndexes.get(items);
  if (!ix) decisionIndexes.set(items, (ix = buildDecisionIndex(items)));
  return ix;
}
