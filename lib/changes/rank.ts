// Step 18: which explained changes matter to whom. Pure functions, used on the server (feed
// order) and in the browser (the profile is kept there).
import type { Profile } from "../client/profile-types";
import type { ChangeImportance, ChangeProfile, ExplainedRow } from "../data/types";

/** Profiles of the home page (step 02) -> the profiles a change card names. */
export const PROFILE_AUDIENCE: Record<Profile, ChangeProfile[]> = {
  accountant: ["accountants", "companies", "sole_proprietors", "employers"],
  relocant: ["foreigners", "individuals", "tenants", "employees"],
  lawyer: [],
};

const RANK: Record<ChangeImportance, number> = { high: 3, medium: 2, low: 1 };

/**
 * Importance of a change for a profile: the highest among the profiles it names that belong to
 * the audience (a lawyer: any profile). 0 when it does not concern the profile.
 */
export function importanceFor(
  row: Pick<ExplainedRow, "who" | "class">,
  profile: Profile | null,
): number {
  if (row.class === "technical" || !row.who?.length) return 0;
  const audience = profile ? PROFILE_AUDIENCE[profile] : [];
  const ranks = row.who
    .filter((w) => !audience.length || audience.includes(w.profile))
    .map((w) => RANK[w.importance]);
  return ranks.length ? Math.max(...ranks) : 0;
}

export function importanceName(rank: number): ChangeImportance | null {
  return rank >= 3 ? "high" : rank === 2 ? "medium" : rank === 1 ? "low" : null;
}

/** Most important for the profile first, then newest. Technical changes last. */
export function sortForProfile<T extends ExplainedRow>(rows: T[], profile: Profile | null): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.class === "technical") - Number(b.class === "technical") ||
      importanceFor(b, profile) - importanceFor(a, profile) ||
      b.date.localeCompare(a.date) ||
      a.id.localeCompare(b.id),
  );
}

/** The best "what it means for you" sentence: the first audience profile the card has one for. */
export function profileNote<T>(
  byProfile: Partial<Record<ChangeProfile, T>> | undefined,
  who: ExplainedRow["who"],
  profile: Profile | null,
): { profile: ChangeProfile; note: T } | null {
  if (!byProfile) return null;
  const audience = profile ? PROFILE_AUDIENCE[profile] : [];
  const order = [
    ...(who ?? []).filter((w) => !audience.length || audience.includes(w.profile)).map((w) => w.profile),
    ...audience,
  ];
  for (const p of order) if (byProfile[p]) return { profile: p, note: byProfile[p] as T };
  return null;
}
