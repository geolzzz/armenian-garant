import "server-only";

// Court practice for the AI lawyer (step 09): legal positions of the Court of Cassation on the
// articles retrieved for a question. They go to the model as a separate block it may cite as
// [P1], [P2]; they are never norms, so the citation check of norms is unchanged.
import { dataSource } from "../data";
import type { LegalPosition, PracticeHit } from "../data/types";
import type { Source } from "./context";
import type { PracticeRef } from "./schema";

export interface PracticeSource {
  pid: string;
  /** Article address the position was found for. */
  address: string;
  hit: PracticeHit;
  position: LegalPosition;
}

const PER_ARTICLE = 2;

/** Positions on the first retrieved articles, newest decisions first within an article. */
export async function practiceFor(
  sources: Source[],
  limit = 6,
): Promise<PracticeSource[]> {
  const out: PracticeSource[] = [];
  const seen = new Set<string>();
  for (const s of sources.slice(0, 12)) {
    if (out.length >= limit) break;
    const hits = (await dataSource.getPractice(s.address))
      .filter((h) => h.decision.court === "cassation" && h.positions.length)
      .sort((a, b) =>
        (b.decision.date ?? "").localeCompare(a.decision.date ?? ""),
      );
    let n = 0;
    for (const h of hits) {
      if (n >= PER_ARTICLE || out.length >= limit) break;
      if (seen.has(h.decision.id)) continue;
      seen.add(h.decision.id);
      n++;
      out.push({
        pid: `P${out.length + 1}`,
        address: s.address,
        hit: h,
        position: h.positions[0],
      });
    }
  }
  return out;
}

export function practiceForModel(list: PracticeSource[]): string {
  if (!list.length) return "";
  const rows = list.map(
    (p) =>
      `[${p.pid}] Court of Cassation, ${p.hit.decision.date ?? ""}, case ${p.hit.decision.case_number ?? ""}, on ${p.address}\n` +
      `Position: ${p.position.hy}\nQuote from the decision: «${p.position.quote}»`,
  );
  return `<practice>\n${rows.join("\n\n")}\n</practice>`;
}

/**
 * Positions shown with the answer: those the model relied on first, then those attached to
 * the norms it cited (after the citation check), at most four.
 */
export function practiceRefs(
  list: PracticeSource[],
  cited: string[],
  citedAddresses: string[],
  locale: string,
): PracticeRef[] {
  const articles = new Set(
    citedAddresses.map((a) => a.split(":").slice(0, 2).join(":")),
  );
  const chosen = [
    ...list.filter((p) => cited.includes(p.pid)),
    ...list.filter((p) => !cited.includes(p.pid) && articles.has(p.address)),
  ].slice(0, 4);
  return chosen.map((p) => ({
    pid: p.pid,
    cited: cited.includes(p.pid),
    href: `/${locale}/practice/${p.hit.decision.id}`,
    court: p.hit.decision.court,
    date: p.hit.decision.date,
    caseNumber: p.hit.decision.case_number,
    address: p.address,
    text: (locale === "hy" ? p.position.hy : p.position.ru) || p.position.hy,
    textLang: locale === "hy" ? "hy" : "ru",
    quote: p.position.quote,
  }));
}
