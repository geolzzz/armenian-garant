// Rebuilds an edition of an act from the edition store (public/data/editions/{act}.json): the
// store keeps every structure node once and each edition as a list of (depth, node id).
// No runtime imports: the comparison tests run this file directly with Node.
import type { Act, Part, StoredEdition, StructureNode } from "./types.ts";

export interface EditionStoreFile {
  act_id: number;
  editions: (StoredEdition & { tree?: number[]; preamble?: number; parts?: number })[];
  nodes: unknown[];
}

/**
 * Editions newest first by the day each took effect. ARLIS lists them by the date of the amending
 * act, and an act adopted earlier can take effect later (Civil Code: the act of 25.03.2026 from
 * 28.04.2026, the act of 26.03.2026 from 08.04.2026), which put neighbouring editions out of
 * order and showed the later change as undone. The current edition stays first.
 */
export function sortEditions<T extends Pick<StoredEdition, "date" | "valid" | "current">>(
  editions: T[],
): T[] {
  const key = (e: T) => e.valid?.from ?? e.date ?? "";
  return editions
    .map((e, i) => ({ e, i }))
    .sort((a, b) =>
      a.e.current !== b.e.current
        ? a.e.current
          ? -1
          : 1
        : key(b.e).localeCompare(key(a.e)) || a.i - b.i,
    )
    .map((x) => x.e);
}

export function decodeEdition(
  store: EditionStoreFile,
  current: Act,
  editionId: number,
  actId: number,
): Act | null {
  const row = store.editions.find((e) => e.id === editionId);
  if (!row?.tree) return null;
  const node = (i: number) => store.nodes[i] as Record<string, unknown>;
  const structure: StructureNode[] = [];
  const stack: { depth: number; node: StructureNode }[] = [];
  for (let i = 0; i < row.tree.length; i += 2) {
    const depth = row.tree[i];
    const raw = { ...node(row.tree[i + 1]) };
    if (typeof raw.parts === "number")
      raw.parts = (node(raw.parts) as { parts: (Part | number)[] }).parts.map(
        // Parts are stored as separate nodes (ids); the "kind" tag is dropped.
        (p) => {
          if (typeof p !== "number") return p;
          const { kind: _kind, ...part } = node(p);
          void _kind;
          if (Array.isArray(part.points))
            part.points = part.points.map((x: unknown) => {
              if (typeof x !== "number") return x;
              const { kind: _k, ...pt } = node(x);
              void _k;
              return pt;
            });
          return part as unknown as Part;
        },
      );
    const n = { ...raw, children: [] } as unknown as StructureNode;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children!.push(n);
    else structure.push(n);
    stack.push({ depth, node: n });
  }
  return {
    ...current,
    arlis_id: editionId,
    original_id: editionId,
    translations: {},
    translation_outdated: false,
    edition_valid: row.valid ?? undefined,
    source_url: row.source_url ?? `https://www.arlis.am/hy/acts/${editionId}`,
    fetched_at: row.fetched_at ?? current.fetched_at,
    data_source: row.data_source ?? current.data_source,
    preamble: (node(row.preamble!) as { text: string[] }).text,
    parts: (node(row.parts!) as { parts: Part[] }).parts,
    structure,
    historic: {
      current_id: actId,
      date: row.date,
      changing_act: row.changing_act,
    },
  };
}
