// Two editions of an act side by side (step 08): articles matched by number, each pair diffed
// word by word. Notes on amendments are left out: they change with every edition and would
// mark every article as changed.
import type { Act, Part, StructureNode } from "./data/types.ts";
import { diffWords, hasVisibleChange, normalizeText, type DiffPiece } from "./diff.ts";

export interface CompareRow {
  key: string;
  kind: "heading" | "article" | "body";
  number: string;
  title: string;
  state: "same" | "changed" | "added" | "removed";
  pieces: DiffPiece[];
}

function partsText(parts: Part[] | undefined): string {
  return (parts ?? [])
    .map((p) => {
      const head = p.numbered === false ? "" : `${p.number}. `;
      const points = (p.points ?? [])
        .map((pt) => {
          const subs = (pt.subpoints ?? [])
            .map((s) => `\n    ${s.number}) ${s.text}`)
            .join("");
          return `\n  ${pt.number}) ${pt.text}${subs}`;
        })
        .join("");
      return `${head}${p.text}${points}`;
    })
    .join("\n");
}

interface Unit {
  key: string;
  kind: CompareRow["kind"];
  number: string;
  title: string;
  text: string;
}

function units(act: Act): Unit[] {
  const out: Unit[] = [];
  const walk = (nodes: StructureNode[]) => {
    for (const n of nodes) {
      if (n.kind === "article")
        out.push({
          key: `art-${n.number}`,
          kind: "article",
          number: n.number,
          title: n.title ?? "",
          text:
            n.status === "repealed"
              ? ""
              : `${n.title ?? ""}\n${partsText(n.parts)}`.trim(),
        });
      else {
        out.push({
          key: `${n.kind}-${n.number}`,
          kind: "heading",
          number: n.number,
          title: n.title ?? "",
          text: `${n.title ?? ""}`,
        });
        walk(n.children ?? []);
      }
    }
  };
  if (act.parts?.length)
    out.push({
      key: "body",
      kind: "body",
      number: "",
      title: "",
      text: partsText(act.parts),
    });
  walk(act.structure ?? []);
  return out;
}

export function compareActs(from: Act, to: Act): CompareRow[] {
  const a = units(from);
  const b = units(to);
  const inB = new Map(b.map((u) => [u.key, u]));
  const inA = new Map(a.map((u) => [u.key, u]));
  // The new edition's order; units only in the old one go after their old predecessor.
  const order: Unit[] = [...b];
  let prev: string | null = null;
  for (const u of a) {
    if (!inB.has(u.key)) {
      const at = prev ? order.findIndex((x) => x.key === prev) + 1 : 0;
      order.splice(at, 0, u);
    }
    prev = u.key;
  }
  return order.map((u) => {
    const old = inA.get(u.key);
    const neu = inB.get(u.key);
    const before = old?.text ?? "";
    const after = neu?.text ?? "";
    const state: CompareRow["state"] =
      !old || (!before && after)
        ? "added"
        : !neu || (before && !after)
          ? "removed"
          : normalizeText(before) === normalizeText(after)
            ? "same"
            : "changed";
    let pieces =
      state === "same" ? [{ op: "eq" as const, text: after }] : diffWords(before, after);
    // Texts equal in compared form (spacing, quote and comma variants) are not a change, and an
    // article is never marked "changed" without a highlighted word to show for it.
    const shownState = state === "changed" && !hasVisibleChange(pieces) ? "same" : state;
    if (shownState === "same") pieces = [{ op: "eq", text: after }];
    return {
      key: u.key,
      kind: u.kind,
      number: u.number,
      title: (neu ?? old)!.title,
      state: shownState,
      pieces,
    };
  });
}
