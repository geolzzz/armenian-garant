// Texts of norms by address, in the shape the model reads and the checker compares against.
// Pure: works on an Act already loaded through lib/data.
import type { Act, Part, StructureNode } from "../data/types";

export function findArticle(
  nodes: StructureNode[],
  number: string,
): StructureNode | undefined {
  for (const n of nodes) {
    if (n.kind === "article" && n.number === number) return n;
    const inner = n.children && findArticle(n.children, number);
    if (inner) return inner;
  }
  return undefined;
}

function partText(p: Part): string {
  const out = [p.text];
  for (const pt of p.points ?? []) {
    out.push(`${pt.number}) ${pt.text}`);
    for (const sp of pt.subpoints ?? []) out.push(`${sp.number}) ${sp.text}`);
  }
  return out.join("\n");
}

/** Text of an article, part or point; null when the address does not exist in the act. */
export function normText(
  act: Act,
  article: string,
  part?: string,
  point?: string,
): string | null {
  const a = findArticle(act.structure, article);
  if (!a) return null;
  if (!part) {
    return [...(a.intro ?? []), ...(a.parts ?? []).map(partText)].join("\n");
  }
  const p = a.parts?.find((x) => x.number === part);
  if (!p) return null;
  if (!point) return partText(p);
  const pt = p.points?.find((x) => x.number === point);
  if (!pt) return null;
  return [
    pt.text,
    ...(pt.subpoints ?? []).map((s) => `${s.number}) ${s.text}`),
  ].join("\n");
}

/**
 * An article as the model reads it: every part and point on its own line, prefixed with its
 * address, so that the model can cite the exact level it relies on.
 */
export function articleForModel(act: Act, article: StructureNode): string {
  const base = `${act.arlis_id}:art${article.number}`;
  const lines: string[] = [];
  for (const x of article.intro ?? []) lines.push(`[${base}] ${x}`);
  for (const p of article.parts ?? []) {
    lines.push(`[${base}:p${p.number}] ${p.text}`);
    for (const pt of p.points ?? []) {
      const sub = (pt.subpoints ?? [])
        .map((s) => ` ${s.number}) ${s.text}`)
        .join("");
      lines.push(`[${base}:p${p.number}:pt${pt.number}] ${pt.text}${sub}`);
    }
  }
  return lines.join("\n");
}

/** Plain text of an article for a translation shown next to the original (no addresses). */
export function articlePlain(article: StructureNode): string {
  return [
    ...(article.intro ?? []),
    ...(article.parts ?? []).map(
      (p) => `${p.numbered === false ? "" : `${p.number}. `}${partText(p)}`,
    ),
  ].join("\n");
}

/** The edition in force today (no end date, or an end date not yet reached) of an active act. */
export function inForce(
  act: Pick<Act, "status" | "edition_valid">,
  today: string,
): boolean {
  if (act.status !== "active") return false;
  const to = act.edition_valid?.to;
  return !to || to >= today;
}
