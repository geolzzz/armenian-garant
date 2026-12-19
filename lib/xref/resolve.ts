// Turns references found by find.ts into links: an anchor in this act, another act of the
// working set, or the act's page on arlis.am. Pure; the page builds the context (context.ts).
import type { Lang, RefIndex } from "../data/types";
import { normAnchor } from "../search/citation";
import { findRefs, type LevelWord, type NormRef, type Ref } from "./find";
import { titleKey } from "./titles";

export interface XrefContext {
  actId: number;
  lang: Lang;
  /** Anchors present in this act (art-15, art-15-p2, art-15-p2-pt3). */
  anchors: Set<string>;
  /** "old": пункт/կետ name parts (Civil Code); "modern": часть/մաս are parts, пункт/կետ points. */
  style: "old" | "modern";
  /** Base act id -> its acts in the working set by language. */
  workingSet: Map<number, Partial<Record<Lang, number>>>;
  refIndex: RefIndex;
  /** Changing acts listed in this act's editions: number -> [id, date]. */
  editionActs: Map<string, [number, string | null][]>;
  /** Anchors of the other acts of the working set (lib/xref/backlinks.ts), when known. */
  targetAnchors?: Map<number, Set<string>>;
}

export interface XrefLink {
  start: number;
  end: number;
  href: string;
  /** here: anchor in this page; internal: another act of the working set; external: arlis.am. */
  kind: "here" | "internal" | "external";
}

const ARLIS = "https://www.arlis.am/hy/acts/";

export function partPoint(
  levels: { n: string; w: LevelWord }[],
  style: XrefContext["style"],
) {
  const part = levels.find((l) => l.w === "part");
  const punkt = levels.find((l) => l.w === "punkt");
  const sub = levels.find((l) => l.w === "sub");
  if (part) return { part: part.n, point: punkt?.n ?? sub?.n };
  if (punkt)
    return style === "old"
      ? { part: punkt.n, point: sub?.n }
      : { part: undefined, point: punkt.n };
  return { part: undefined, point: undefined };
}

/** The working-set act for a base act, in the page's language when there is a translation. */
function inWorkingSet(ctx: XrefContext, base: number): number | undefined {
  const v = ctx.workingSet.get(base);
  return v?.[ctx.lang] ?? v?.hy;
}

/**
 * An anchor of another act that exists there: a reference to a part the current edition does not
 * have (repealed, renumbered) opens the article, a missing article opens the act itself.
 */
function checkedAnchor(
  ctx: XrefContext,
  id: number,
  anchor?: string,
): string | undefined {
  const known = ctx.targetAnchors?.get(id);
  if (!anchor || !known || known.has(anchor)) return anchor;
  const article = anchor.replace(/-p.*$/, "");
  return known.has(article) ? article : undefined;
}

function actHref(
  ctx: XrefContext,
  base: number,
  wanted?: string,
): Pick<XrefLink, "href" | "kind"> {
  const id = inWorkingSet(ctx, base);
  const anchor =
    id && id !== ctx.actId ? checkedAnchor(ctx, id, wanted) : wanted;
  if (id === ctx.actId)
    return { href: anchor ? `#${anchor}` : "#", kind: "here" };
  if (id)
    return {
      href: `/acts/${id}${anchor ? `#${anchor}` : ""}`,
      kind: "internal",
    };
  return { href: `${ARLIS}${base}`, kind: "external" };
}

function resolveNorm(
  r: NormRef,
  ctx: XrefContext,
  currentArticle?: string,
): Pick<XrefLink, "href" | "kind"> | null {
  const { part, point } = partPoint(r.levels, ctx.style);
  if (r.target.kind === "self") {
    const article = r.article ?? currentArticle;
    if (!article) return null;
    const tries = [
      normAnchor(article, part, point),
      normAnchor(article, part),
      normAnchor(article),
    ];
    const hit = tries.find((a) => ctx.anchors.has(a));
    return hit ? { href: `#${hit}`, kind: "here" } : null;
  }
  // Another act: its parts are only certain when the text says "part"; otherwise the article.
  const explicitPart = r.levels.find((l) => l.w === "part")?.n;
  const anchor = r.article ? normAnchor(r.article, explicitPart) : undefined;
  if (r.target.kind === "code") return actHref(ctx, r.target.base, anchor);
  if (r.target.kind === "number") {
    const found = resolveActNumber(r.target.ref, ctx);
    if (!found || found.kind === "external") return found;
    const path = found.href.split("#")[0];
    const id = Number(path.match(/\/acts\/(\d+)/)?.[1]);
    const checked =
      found.kind === "internal" ? checkedAnchor(ctx, id, anchor) : anchor;
    return { ...found, href: checked ? `${path}#${checked}` : path };
  }
  if (r.target.kind === "law") {
    const base = ctx.refIndex.lawTitles[titleKey(r.target.title)];
    return base ? actHref(ctx, base, anchor) : null;
  }
  return null;
}

function resolveActNumber(
  r: Extract<Ref, { type: "act" }>,
  ctx: XrefContext,
): Pick<XrefLink, "href" | "kind"> | null {
  const pick = (list: [number, string | null][] | undefined) => {
    if (!list?.length) return undefined;
    if (r.date) {
      const exact = list.find(([, d]) => d === r.date);
      if (exact) return exact[0];
    }
    if (r.year) {
      const same = list.filter(([, d]) => d?.startsWith(String(r.year)));
      if (same.length === 1) return same[0][0];
    }
    return list.length === 1 && !r.year ? list[0][0] : undefined;
  };
  // Changing acts of this act first: their ids are exact, and they include acts newer than the dump.
  const changing = pick(ctx.editionActs.get(r.number));
  if (changing) return actHref(ctx, changing);
  const base = pick(ctx.refIndex.numbers[r.number]);
  return base ? actHref(ctx, base) : null;
}

/** Links for one paragraph. `currentArticle` resolves "this article" references. */
export function linkRefs(
  text: string,
  ctx: XrefContext,
  currentArticle?: string,
): XrefLink[] {
  const out: XrefLink[] = [];
  for (const r of findRefs(text, ctx.lang)) {
    const res =
      r.type === "norm"
        ? resolveNorm(r, ctx, currentArticle)
        : resolveActNumber(r, ctx);
    if (res) out.push({ start: r.start, end: r.end, ...res });
  }
  return out;
}
