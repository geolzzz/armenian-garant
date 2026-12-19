import "server-only";

import { getPracticeIndex, getPracticePositions } from "./data";
import type {
  Chamber,
  Court,
  DecisionListItem,
  LegalPosition,
} from "./data/types";
import { findCode, parseCitation } from "./search/citation";
import { getActList } from "./data";

export interface PracticeQuery {
  q?: string;
  court?: Court;
  chamber?: Chamber;
  year?: string;
  /** Working-set act id and article number. */
  act?: number;
  article?: string;
  withPositions?: boolean;
  page?: number;
}

export interface PracticeResult {
  items: (DecisionListItem & { legal: LegalPosition[] })[];
  total: number;
  page: number;
  pages: number;
  years: string[];
  counts: { court: Record<string, number>; chamber: Record<string, number> };
  /** A norm recognised in the query («ГК 15»), applied as a filter. */
  norm?: { act: number; article?: string };
}

const PAGE = 30;
const low = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/և/g, "եվ").replace(/ё/g, "е");

/**
 * Search in court practice. The words are matched against the case number, the official title
 * (without the applicant), the topic and the legal positions, never against the full text: the
 * texts hold names of people, and the prototype has no search by names (CLAUDE.md, rule 5).
 */
export async function searchPractice(
  p: PracticeQuery,
): Promise<PracticeResult> {
  const [index, positions] = await Promise.all([
    getPracticeIndex(),
    getPracticePositions(),
  ]);
  let act = p.act;
  let article = p.article?.trim() || undefined;
  let q = (p.q ?? "").trim();
  let norm: PracticeResult["norm"];
  // «ГК 15», «ՔՕ 15», «Civil Code art. 15» -> the norm filter.
  if (q && !act) {
    const c = parseCitation(q);
    const code = findCode(low(q));
    if (code && (c.article || !c.rest)) {
      const list = await getActList({ limit: 1000 });
      const cur = list.items.find(
        (a) => a.lang === "hy" && (a.base_id ?? a.arlis_id) === code.base,
      );
      if (cur) {
        act = cur.arlis_id;
        article = c.article ?? article;
        norm = { act, article };
        q = c.article ? "" : c.rest;
      }
    }
  }
  const words = low(q)
    .split(/[^\p{L}\p{N}/]+/u)
    .filter((w) => w.length > 1);
  const scope = act ? `${act}:art${article ?? ""}` : null;

  const base = index.filter((d) => {
    if (p.year && !(d.date ?? "").startsWith(p.year)) return false;
    if (p.withPositions && !d.positions) return false;
    if (scope) {
      if (!d.acts.includes(act!)) return false;
      if (
        article &&
        !d.addresses.some((a) => a === scope || a.startsWith(scope + ":"))
      )
        return false;
    }
    if (words.length) {
      const legal = positions[d.id]?.positions ?? [];
      const hay = low(
        [
          d.case_number,
          d.title,
          d.topic_hy,
          d.topic_ru,
          d.subject,
          ...legal.flatMap((x) => [x.hy, x.ru, x.quote]),
        ]
          .filter(Boolean)
          .join(" "),
      );
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const counts = {
    court: {} as Record<string, number>,
    chamber: {} as Record<string, number>,
  };
  for (const d of base) {
    counts.court[d.court] = (counts.court[d.court] ?? 0) + 1;
    if (d.chamber)
      counts.chamber[d.chamber] = (counts.chamber[d.chamber] ?? 0) + 1;
  }
  const filtered = base.filter(
    (d) =>
      (!p.court || d.court === p.court) &&
      (!p.chamber || d.chamber === p.chamber),
  );
  // Decisions with legal positions first when a norm or words narrow the list, then newest.
  const ranked = filtered.sort(
    (a, b) =>
      (scope || words.length
        ? Number(b.positions > 0) - Number(a.positions > 0)
        : 0) || (b.date ?? "").localeCompare(a.date ?? ""),
  );
  const pages = Math.max(1, Math.ceil(ranked.length / PAGE));
  const page = Math.min(Math.max(1, p.page ?? 1), pages);
  const years = [
    ...new Set(index.map((d) => d.date?.slice(0, 4)).filter(Boolean)),
  ]
    .sort()
    .reverse() as string[];
  return {
    items: ranked
      .slice((page - 1) * PAGE, page * PAGE)
      .map((d) => ({ ...d, legal: positions[d.id]?.positions ?? [] })),
    total: ranked.length,
    page,
    pages,
    years,
    counts,
    norm,
  };
}
