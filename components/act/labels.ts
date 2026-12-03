import type { Lang, StructureNode } from "@/lib/data/types";

// Structure labels follow the document's language, not the interface language.
export const ARTICLE: Record<Lang, string> = {
  hy: "Հոդված",
  ru: "Статья",
  en: "Article",
};
const CHAPTER: Record<Lang, string> = {
  hy: "Գլուխ",
  ru: "Глава",
  en: "Chapter",
};

export function nodeLabel(node: StructureNode, lang: Lang): string {
  if (node.kind === "article") return `${ARTICLE[lang]} ${node.number}`;
  if (node.kind === "chapter")
    return /^\d/.test(node.number)
      ? `${CHAPTER[lang]} ${node.number}`
      : node.number;
  return node.number; // sections keep their own wording ("ԱՌԱՋԻՆ ԲԱԺԻՆ")
}

/** Anchor id of a structure node; articles use the norm number, as in {id}:art{N}. */
export function nodeId(node: StructureNode, path: string): string {
  return node.kind === "article"
    ? `art-${node.number}`
    : `${node.kind}-${path}`;
}
