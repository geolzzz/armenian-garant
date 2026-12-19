// References to court decisions inside legal texts and inside other decisions:
//   - Constitutional Court decisions by number: "ՍԴՈ-1148", "СДО-1148", "SDO-1148";
//   - cases of the Court of Cassation and lower courts by case number: "ԵԿԴ/2113/02/10",
//     "ԵԴ1/1120/01/23", "ՎԴ/12345/05/19".
// A reference becomes a link only when the decision is in our practice index: one decision of a
// case opens that decision, several (appeals of one case) open the practice list for the case.
// Case numbers are not personal data; party names are never part of a link (CLAUDE.md rule 5).
// Pure: the index is built by the caller from the practice index (lib/data).
import type { DecisionListItem } from "../data/types";

export interface DecisionIndex {
  /** Constitutional Court decision number ("1148") -> decision id. */
  cc: Map<string, string>;
  /** Case number in normal form -> decision ids, newest first. */
  cases: Map<string, string[]>;
}

export interface DecisionLink {
  start: number;
  end: number;
  /** Path without the locale: /practice/cc-410 or /practice?q=… */
  href: string;
}

const CC_RE =
  /(?<![\p{L}\p{N}])(?:ՍԴՈ|СДО|SDO)\s?[-‐‑–]\s?(\d{1,5})(?!\p{N})/gu;
// Court code (starts with a capital, may hold small letters like ՍնԴ, an optional digit), case number, register, year.
const CASE_RE =
  /(?<![\p{L}\p{N}/])([Ա-Ֆ][Ա-Ֆա-ֆ]{0,4}\d?)\s?\/\s?(\d{3,6})\s?\/\s?(\d{2})\s?\/\s?(\d{2})(?![\p{N}/])/gu;

const caseKey = (court: string, n: string, reg: string, year: string) =>
  `${court}/${n.replace(/^0+/, "").padStart(4, "0")}/${reg}/${year}`;

/** Normal form of a case number as the index stores it ("ԵԿԴ/0123/02/18"). */
export function normalCase(s: string): string | null {
  CASE_RE.lastIndex = 0;
  const m = CASE_RE.exec(s);
  return m ? caseKey(m[1], m[2], m[3], m[4]) : null;
}

export function buildDecisionIndex(items: DecisionListItem[]): DecisionIndex {
  const cc = new Map<string, string>();
  const cases = new Map<string, string[]>();
  const sorted = [...items].sort((a, b) =>
    (b.date ?? "").localeCompare(a.date ?? ""),
  );
  for (const d of sorted) {
    if (!d.case_number) continue;
    if (d.court === "constitutional") {
      const m = /(\d{1,5})\s*$/.exec(d.case_number);
      if (m && !cc.has(m[1])) cc.set(m[1], d.id);
      continue;
    }
    const key = normalCase(d.case_number);
    if (key) cases.set(key, [...(cases.get(key) ?? []), d.id]);
  }
  return { cc, cases };
}

/** Links to decisions of the index found in `text`, in order, without overlaps. */
export function findDecisionLinks(
  text: string,
  index: DecisionIndex,
  /** Decision whose own text this is: no link to itself. */
  self?: string,
): DecisionLink[] {
  const out: DecisionLink[] = [];
  for (const m of text.matchAll(CC_RE)) {
    const id = index.cc.get(m[1]);
    if (id && id !== self)
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        href: `/practice/${id}`,
      });
  }
  for (const m of text.matchAll(CASE_RE)) {
    const key = caseKey(m[1], m[2], m[3], m[4]);
    const ids = (index.cases.get(key) ?? []).filter((x) => x !== self);
    if (!ids.length) continue;
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      href:
        ids.length === 1
          ? `/practice/${ids[0]}`
          : `/practice?q=${encodeURIComponent(key)}`,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}
