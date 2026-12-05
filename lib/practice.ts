import type { Act } from "./data/types";

/**
 * The working-set act whose practice an act card shows: the current Armenian act for its
 * translations and for its earlier editions (article numbers are shared).
 */
export function practiceActId(act: Act): number {
  if (act.historic) return act.historic.current_id;
  return act.lang === "hy" ? act.arlis_id : act.original_id;
}
