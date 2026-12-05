import "server-only";

// The document check (step 13): every reference to a norm of RA law in a client's document,
// checked against the working set without AI. The text stays in memory: nothing here writes it
// anywhere or logs it.
import {
  getActList,
  getActOrEdition,
  getEditionHistory,
  getExplainedIndex,
  getRefIndex,
} from "../data";
import type { Act, Lang, RefIndex, StructureNode } from "../data/types";
import { readNotes } from "../act-notes";
import { loadAct } from "../ai/context";
import { findArticle, normText } from "../ai/norms";
import { normAnchor } from "../search/citation";
import { styleOf } from "../xref/context";
import type { ActNumberRef } from "../xref/find";
import { partPoint } from "../xref/resolve";
import { titleKey } from "../xref/titles";
import { documentDate } from "./dates";
import { findDocRefs, paragraphLang, type DocRef } from "./refs";
import {
  STATUS_ORDER,
  type CheckRef,
  type CheckReport,
  type RefLink,
  type RefStatus,
} from "./types";

const ARLIS = "https://www.arlis.am/hy/acts/";
const TEXT_MAX = 700;
const clip = (s: string) =>
  s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX).trimEnd()}…` : s;

interface Ctx {
  today: string;
  docDate: string | null;
  /** Base act id -> Armenian act of the working set. */
  workingSet: Map<number, number>;
  refIndex: RefIndex;
  editions: Map<number, Promise<Act | null>>;
}

function pickNumber(r: ActNumberRef, refIndex: RefIndex): number | null {
  const list = refIndex.numbers[r.number];
  if (!list?.length) return null;
  if (r.date) {
    const exact = list.find(([, d]) => d === r.date);
    if (exact) return exact[0];
  }
  if (r.year) {
    const same = list.filter(([, d]) => d?.startsWith(String(r.year)));
    if (same.length === 1) return same[0][0];
  }
  return list.length === 1 ? list[0][0] : null;
}

function baseOf(r: DocRef, ctx: Ctx): number | null {
  switch (r.target.kind) {
    case "code":
      return r.target.base;
    case "law":
      return ctx.refIndex.lawTitles[titleKey(r.target.title)] ?? null;
    case "number":
      return pickNumber(r.target.ref, ctx.refIndex);
    default:
      return null;
  }
}

function* articlesOf(nodes: StructureNode[]): Generator<StructureNode> {
  for (const n of nodes) {
    if (n.kind === "article") yield n;
    if (n.children) yield* articlesOf(n.children);
  }
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return d[a.length][b.length];
}

/** Articles that the author may have meant: one digit off, swapped, or a neighbour. */
function nearArticles(act: Act, wanted: string): RefLink[] {
  const w = parseFloat(wanted);
  return [...articlesOf(act.structure)]
    .filter((a) => a.status !== "repealed")
    .map((a) => {
      const dist = editDistance(a.number, wanted);
      const swapped =
        a.number.length === wanted.length &&
        [...a.number].sort().join() === [...wanted].sort().join();
      return { a, score: swapped ? 0.5 : dist, gap: Math.abs(parseFloat(a.number) - w) };
    })
    .filter((x) => x.score <= 1)
    .sort((x, y) => x.score - y.score || x.gap - y.gap)
    .slice(0, 4)
    .map(({ a }) => ({
      label: `${a.number}. ${a.title ?? ""}`.trim(),
      href: `/acts/${act.arlis_id}#${normAnchor(a.number)}`,
    }));
}

/** Id of a changing act named in the act's edition list ("12.11.2026, ՀՕ-468-Ն"). */
function changingActHref(act: Act, number: string, date?: string): string | undefined {
  const e = act.editions.find(
    (x) =>
      x.changing_act_id &&
      x.changing_act?.includes(number) &&
      (!date || x.date === date || x.changing_act?.startsWith(date.split("-").reverse().join("."))),
  );
  return e?.changing_act_id ? `${ARLIS}${e.changing_act_id}` : undefined;
}

const REPEALED_TEXT = /ուժը\s+կորցր/u;

interface Unit {
  part?: string;
  point?: string;
  text: string | null;
}

/**
 * Part and point as the act names them. "Пункт" is a part in old codes and a point in newer
 * ones, and authors of documents mix the two up, so the other reading is tried before a
 * reference is called missing.
 */
function unitOf(act: Act, article: StructureNode, levels: DocRef["levels"]): Unit & { missing?: "part" | "point" } {
  const style = styleOf(act);
  const readings = [style, style === "old" ? "modern" : "old"] as const;
  let first: (Unit & { missing?: "part" | "point" }) | null = null;
  for (const s of readings) {
    const pp = partPoint(levels, s);
    const point = pp.point;
    let part = pp.part;
    // A point of an article without numbered parts, or of the only part that has it.
    if (!part && point) {
      const parts = article.parts ?? [];
      const holders = parts.filter((p) => p.points?.some((x) => x.number === point));
      if (parts.length === 1) part = parts[0].number;
      else if (holders.length === 1) part = holders[0].number;
    }
    // A point needs its part: without one, normText would answer with the whole article.
    const text = point && !part ? null : normText(act, article.number, part, point);
    const missing: "part" | "point" | undefined =
      text === null
        ? part && !article.parts?.some((p) => p.number === part)
          ? "part"
          : "point"
        : undefined;
    const u = { part, point, text, missing };
    if (text !== null) return u;
    first ??= u;
  }
  return first!;
}

async function editionOn(actId: number, date: string, ctx: Ctx) {
  const history = await getEditionHistory(actId);
  if (!history) return null;
  const current = history.editions.find((e) => e.current);
  // Newest first; older editions of the dump have no validity period, only the date of the
  // changing act, which is close enough to tell which edition stood on the document date.
  const then = history.editions.find(
    (e) => e.available && (e.valid?.from ?? e.date ?? "9999") <= date,
  );
  if (!then || !current || then.current) return null;
  let p = ctx.editions.get(then.id);
  if (!p) {
    p = getActOrEdition(then.id);
    ctx.editions.set(then.id, p);
  }
  return { then, current, act: await p };
}

async function checkRef(r: DocRef, id: number, ctx: Ctx): Promise<CheckRef> {
  const out: CheckRef = {
    id,
    para: r.para,
    start: r.start,
    end: r.end,
    text: r.text,
    level: r.level,
    status: "unknown",
    reason: "act_unknown",
  };
  const base = baseOf(r, ctx);
  if (!base) return out;
  const actId = ctx.workingSet.get(base);
  if (!actId) {
    const info = ctx.refIndex.bases[String(base)];
    out.act = {
      base,
      title: info?.t ?? "",
      number: info?.n || undefined,
      href: `${ARLIS}${base}`,
    };
    if (info?.s === "lost_force") {
      out.status = "lost";
      out.reason = "act_lost";
      out.lost = { date: info.l ?? undefined };
    } else out.reason = "act_not_in_base";
    return out;
  }
  const act = await loadAct(actId);
  if (!act) return out;
  out.act = {
    id: act.arlis_id,
    base,
    title: act.title,
    number: act.number || undefined,
    href: `/acts/${act.arlis_id}`,
  };
  if (act.status === "lost_force") {
    out.status = "lost";
    out.reason = "act_lost";
    out.lost = { date: act.dates.lost_force ?? undefined };
    return out;
  }
  if (r.level === "act" || !r.article) {
    out.status = "ok";
    out.reason = "ok";
    return out;
  }

  const article = findArticle(act.structure, r.article);
  out.norm = { article: r.article };
  if (!article) {
    out.status = "not_found";
    out.reason = "article_missing";
    out.suggestions = nearArticles(act, r.article);
    return out;
  }
  const facts = readNotes(article.notes ?? [], ctx.today);
  const repeal = [...facts.changes].reverse().find((c) => c.kind === "repealed");
  if (article.status === "repealed") {
    out.status = "lost";
    out.reason = "repealed";
    out.href = `/acts/${act.arlis_id}#${normAnchor(article.number)}`;
    out.lost = repeal
      ? { date: repeal.date, act: repeal.act, actHref: changingActHref(act, repeal.act, repeal.date) }
      : {};
    return out;
  }

  const unit = unitOf(act, article, r.levels);
  out.norm = { article: article.number, part: unit.part, point: unit.point };
  if (unit.text === null) {
    out.status = "not_found";
    out.reason = unit.missing === "part" ? "part_missing" : "point_missing";
    out.href = `/acts/${act.arlis_id}#${normAnchor(article.number)}`;
    out.suggestions = [
      {
        label: `${article.number}. ${article.title ?? ""}`.trim(),
        href: out.href,
      },
    ];
    return out;
  }
  out.address = [
    `${act.arlis_id}:art${article.number}`,
    unit.part ? `p${unit.part}` : null,
    unit.point ? `pt${unit.point}` : null,
  ]
    .filter(Boolean)
    .join(":");
  out.href = `/acts/${act.arlis_id}#${normAnchor(article.number, unit.part, unit.point)}`;
  out.normText = clip(unit.text);
  if (unit.part && REPEALED_TEXT.test(unit.text) && unit.text.length < 200) {
    out.status = "lost";
    out.reason = "repealed";
    return out;
  }

  out.future = facts.future
    .filter((f) => !f.until)
    .map((f) => ({ date: f.date, act: f.act }));
  if (ctx.docDate) {
    const after = facts.changes.filter(
      (c) => c.kind !== "repealed" && c.date > ctx.docDate!,
    );
    if (after.length) {
      out.changes = after.map((c) => ({
        date: c.date,
        act: c.act,
        kind: c.kind,
        actHref: changingActHref(act, c.act, c.date),
      }));
      out.status = "changed";
      out.reason = "changed";
      const base = act.base_id ?? act.arlis_id;
      const explained = (await getExplainedIndex())
        .filter(
          (x) =>
            x.explained &&
            x.summary &&
            x.base_id === base &&
            x.article === article.number &&
            x.date > ctx.docDate!,
        )
        .map((x) => ({ id: x.id, date: x.date, editionId: x.edition_id, summary: x.summary! }));
      if (explained.length) out.explained = explained;
      // With the edition history (step 08) the cited unit itself is compared.
      const ed = await editionOn(act.arlis_id, ctx.docDate, ctx).catch(() => null);
      if (ed) {
        out.compareHref = `/acts/${act.arlis_id}/compare?from=${ed.then.id}&to=${ed.current.id}`;
        const old = ed.act
          ? normText(ed.act, article.number, unit.part, unit.point)
          : null;
        if (old !== null && old.replace(/\s+/g, " ").trim() === unit.text.replace(/\s+/g, " ").trim()) {
          out.reason = "changed_other_part";
          out.status = out.future.length ? "pending" : "ok";
        } else if (old !== null) out.oldText = clip(old);
      }
      if (out.status === "changed") return out;
    }
  }
  if (out.future.length) {
    out.status = "pending";
    out.reason = "pending";
    return out;
  }
  if (out.reason !== "changed_other_part") {
    out.status = "ok";
    out.reason = ctx.docDate ? "ok" : "ok_no_date";
  }
  return out;
}

export interface CheckInput {
  paragraphs: string[];
  /** ISO date given by the user; the text is searched when absent. */
  date?: string | null;
  source: CheckReport["source"];
}

export async function checkDocument(input: CheckInput): Promise<CheckReport> {
  const t0 = performance.now();
  const paragraphs = input.paragraphs;
  const today = new Date().toISOString().slice(0, 10);
  const found = documentDate(paragraphs);
  const docDate = input.date || found;
  const [hy, refIndex] = await Promise.all([
    getActList({ lang: "hy" as Lang, limit: 1000 }),
    getRefIndex(),
  ]);
  const workingSet = new Map<number, number>();
  for (const a of hy.items) workingSet.set(a.base_id ?? a.arlis_id, a.arlis_id);
  const ctx: Ctx = { today, docDate, workingSet, refIndex, editions: new Map() };

  const docRefs = findDocRefs(paragraphs);
  const refs = await Promise.all(docRefs.map((r, i) => checkRef(r, i + 1, ctx)));
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<RefStatus, number>;
  for (const r of refs) counts[r.status]++;
  return {
    paragraphs,
    langs: paragraphs.map(paragraphLang),
    docDate,
    docDateFromText: !input.date && !!found,
    today,
    refs,
    counts,
    ms: Math.round(performance.now() - t0),
    chars: paragraphs.reduce((n, p) => n + p.length, 0),
    source: input.source,
  };
}

/** Paragraphs of a plain text: blank lines and line breaks split, soft hyphens at line ends join. */
export function toParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2")
    .split(/\n/)
    .map((s) => s.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean);
}
