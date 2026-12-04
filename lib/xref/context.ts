import "server-only";

import { getAct, getActList, getRefIndex } from "../data";
import type {
  Act,
  ActListItem,
  Lang,
  Part,
  RefIndex,
  StructureNode,
} from "../data/types";
import { normAnchor } from "../search/citation";
import type { XrefContext } from "./resolve";

export function collectAnchors(nodes: StructureNode[], out: Set<string>) {
  for (const n of nodes) {
    if (n.kind === "article") {
      out.add(normAnchor(n.number));
      for (const p of n.parts ?? []) {
        out.add(normAnchor(n.number, p.number));
        for (const pt of p.points ?? [])
          out.add(normAnchor(n.number, p.number, pt.number));
      }
    }
    collectAnchors(n.children ?? [], out);
  }
}

function allText(nodes: StructureNode[], parts: Part[]): string {
  const out: string[] = [];
  const walk = (ns: StructureNode[]) =>
    ns.forEach((n) => {
      (n.parts ?? []).forEach((p) => out.push(p.text));
      walk(n.children ?? []);
    });
  walk(nodes);
  parts.forEach((p) => out.push(p.text));
  return out.join("\n");
}

/**
 * How the act names the levels of an article, judged by its references to itself:
 * the Civil Code says "пункт 2 настоящей статьи" for a part, newer codes "часть 2".
 */
export function styleOf(act: Act): XrefContext["style"] {
  const text = allText(act.structure, act.parts);
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const [punkt, part] =
    act.lang === "hy"
      ? [
          count(/սույն հոդվածի \d+(?:\.\d+)?(?:-?(?:ին|րդ))? կետ/gu),
          count(/սույն հոդվածի \d+(?:\.\d+)?(?:-?(?:ին|րդ))? մաս/gu),
        ]
      : act.lang === "ru"
        ? [
            count(/пункт\p{L}* \d+(?:\.\d+)? настоящей статьи/giu),
            count(/част\p{L}* \d+(?:\.\d+)? настоящей статьи/giu),
          ]
        : [
            count(/(?:paragraph|point)s? \d+(?:\.\d+)? of this Article/gi),
            count(/parts? \d+(?:\.\d+)? of this Article/gi),
          ];
  return punkt > part ? "old" : "modern";
}

const EDITION_ACT = /(\d{2})\.(\d{2})\.(\d{4}),\s*(.+?)\s*,?$/;

export interface XrefData {
  /** Working set by language: hy, ru, en. */
  lists: ActListItem[][];
  refIndex: RefIndex;
  /** The Armenian original of a translation (its edition list names the changing acts). */
  original: Act | null;
}

/** Base act id -> working-set acts by language (translations point at the Armenian act). */
export function workingSetOf(
  lists: ActListItem[][],
): Map<number, Partial<Record<Lang, number>>> {
  const hyBase = new Map<number, number>();
  for (const a of lists[0]) hyBase.set(a.arlis_id, a.base_id ?? a.arlis_id);
  const workingSet = new Map<number, Partial<Record<Lang, number>>>();
  for (const list of lists)
    for (const a of list) {
      const base =
        a.lang === "hy" ? (a.base_id ?? a.arlis_id) : hyBase.get(a.original_id);
      if (!base) continue;
      const v = workingSet.get(base) ?? {};
      v[a.lang] = a.arlis_id;
      workingSet.set(base, v);
    }
  return workingSet;
}

export function buildXrefContext(
  act: Act,
  data: XrefData,
  workingSet = workingSetOf(data.lists),
): XrefContext {
  const editions = act.editions.length
    ? act.editions
    : (data.original?.editions ?? []);
  const editionActs = new Map<string, [number, string | null][]>();
  for (const e of editions) {
    const m = e.changing_act?.match(EDITION_ACT);
    if (!m || !e.changing_act_id) continue;
    const number = m[4].trim();
    const list = editionActs.get(number) ?? [];
    list.push([e.changing_act_id, `${m[3]}-${m[2]}-${m[1]}`]);
    editionActs.set(number, list);
  }
  const anchors = new Set<string>();
  collectAnchors(act.structure, anchors);
  return {
    actId: act.arlis_id,
    lang: act.lang,
    anchors,
    style: styleOf(act),
    workingSet,
    refIndex: data.refIndex,
    editionActs,
  };
}

/** Everything linkRefs needs for one act, through the cached data functions (pages, routes). */
export async function xrefContext(act: Act): Promise<XrefContext> {
  const [refIndex, ...lists] = await Promise.all([
    getRefIndex(),
    ...(["hy", "ru", "en"] as Lang[]).map((lang) =>
      getActList({ lang, limit: 1000 }),
    ),
  ]);
  const original =
    act.lang !== "hy" &&
    act.original_id !== act.arlis_id &&
    !act.editions.length
      ? await getAct(act.original_id)
      : null;
  // backlinks.ts builds contexts itself: imported here at call time, not at module load.
  const { getBacklinks } = await import("./backlinks");
  return {
    ...buildXrefContext(act, {
      lists: lists.map((l) => l.items),
      refIndex,
      original,
    }),
    targetAnchors: (await getBacklinks()).anchorsOf,
  };
}
