import type { RfConcordance, RfConcordanceEdit } from "../data/types";

/**
 * The lawyer's decisions (/admin/review, «Соответствия РФ») over the model's map: a confirmed row
 * keeps only the Russian articles the lawyer kept, a rejected one has no counterpart. Kept apart
 * from the map (lib/compare/concordance_edits.json), so that rebuilding the map keeps them.
 */
export function applyRfEdits(
  map: Record<string, RfConcordance>,
  edits: Record<string, RfConcordanceEdit>,
): Record<string, RfConcordance> {
  const out = { ...map };
  for (const [key, e] of Object.entries(edits)) {
    const row = out[key];
    if (!row) continue;
    const reviewed = {
      action: e.action,
      by: e.reviewer,
      at: e.at,
      comment: e.comment,
    };
    if (e.action === "reject") {
      out[key] = {
        ...row,
        rf_addresses: [],
        matches: [],
        match: "none",
        review: false,
        reviewed,
      };
      continue;
    }
    const keep = new Set(e.rf_addresses);
    const matches = row.matches.filter((m) => keep.has(m.rf));
    out[key] = {
      ...row,
      rf_addresses: matches.map((m) => m.rf),
      matches,
      match: !matches.length
        ? "none"
        : matches.some((m) => m.match === "full")
          ? "full"
          : "partial",
      review: false,
      reviewed,
    };
  }
  return out;
}
