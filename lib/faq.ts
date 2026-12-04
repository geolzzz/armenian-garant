import "server-only";

// Editorial answers (step 11): the tree of situations with the questions in it, a word search
// over the questions, and the place of an answer in the tree.
import { getFaqArticleIndex, getFaqQuestions, getFaqTree } from "./data";
import type { FaqAnswer, FaqNorm, FaqQuestion, FaqTreeNode, Lang, Tri } from "./data/types";
import { legacyToAddress, markerAddresses, normOrder, renderMarkers } from "./ai/markers";

export interface FaqNodeView {
  node: FaqTreeNode;
  /** Ids of the node and its ancestors, from the sphere down. */
  path: string[];
  questions: FaqQuestion[];
  children: FaqNodeView[];
  /** Questions in this node and below; answered: with a published answer. */
  total: number;
  answered: number;
}

const published = (q: FaqQuestion) =>
  q.status === "auto_verified" || q.status === "lawyer_approved";

function words(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);
}

/** Every query word (or its first 5 letters, a crude stem) occurs in one of the question texts. */
export function matchesQuery(q: FaqQuestion, query: string): boolean {
  const ws = words(query);
  if (!ws.length) return true;
  const hay = words(`${q.question.hy} ${q.question.ru} ${q.question.en}`);
  return ws.every((w) => {
    const stem = w.length > 5 ? w.slice(0, 5) : w;
    return hay.some((h) => h.startsWith(stem));
  });
}

/** The tree with questions attached; with a query, only branches that contain matches. */
export async function faqTreeView(query = ""): Promise<FaqNodeView[]> {
  const [tree, questions] = await Promise.all([
    getFaqTree(),
    getFaqQuestions(),
  ]);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const build = (node: FaqTreeNode, trail: string[]): FaqNodeView | null => {
    const path = [...trail, node.id];
    const qs = (node.questions ?? [])
      .map((id) => byId.get(id))
      .filter((q): q is FaqQuestion => !!q && matchesQuery(q, query))
      // answered first, then by score
      .sort(
        (a, b) =>
          Number(published(b)) - Number(published(a)) || b.score - a.score,
      );
    const children = (node.children ?? [])
      .map((c) => build(c, path))
      .filter((c): c is FaqNodeView => !!c);
    const total = qs.length + children.reduce((s, c) => s + c.total, 0);
    if (!total) return null;
    return {
      node,
      path,
      questions: qs,
      children,
      total,
      answered:
        qs.filter(published).length +
        children.reduce((s, c) => s + c.answered, 0),
    };
  };
  return (tree?.spheres ?? [])
    .map((s) => build(s, []))
    .filter((s): s is FaqNodeView => !!s);
}

/** Nodes along a tree path (sphere, topic, subtopic), for breadcrumbs and the "Topic" box. */
export async function faqTrail(path: string[]): Promise<FaqTreeNode[]> {
  const tree = await getFaqTree();
  const out: FaqTreeNode[] = [];
  let level = tree?.spheres ?? [];
  for (const id of path) {
    const n = level.find((x) => x.id === id);
    if (!n) break;
    out.push(n);
    level = n.children ?? [];
  }
  return out;
}

export const faqText = (t: Partial<Record<Lang, string>>, locale: string) =>
  t[locale as Lang] || t.hy || "";

export const isPublished = published;

/** Published answers matching a query, for the search page (step 04). */
export async function searchFaq(query: string, limit = 5) {
  const qs = (await getFaqQuestions()).filter(
    (q) => published(q) && matchesQuery(q, query),
  );
  return { total: qs.length, items: qs.slice(0, limit) };
}

/** Published answers citing articles of an act (its Armenian id), in article order. */
export async function faqForAct(
  actId: number,
): Promise<{ article: string; question: FaqQuestion }[]> {
  const [index, questions] = await Promise.all([
    getFaqArticleIndex(),
    getFaqQuestions(),
  ]);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const prefix = `${actId}:art`;
  const out: { article: string; question: FaqQuestion }[] = [];
  const seen = new Set<string>();
  const keys = Object.keys(index)
    .filter((k) => k.startsWith(prefix))
    .sort((a, b) =>
      a.slice(prefix.length).localeCompare(b.slice(prefix.length), "en", {
        numeric: true,
      }),
    );
  for (const k of keys)
    for (const id of index[k]) {
      const q = byId.get(id);
      if (q && !seen.has(id)) {
        seen.add(id);
        out.push({ article: k.slice(prefix.length), question: q });
      }
    }
  return out;
}

export interface NumberedFaq {
  short: string;
  full: string;
  steps: string[];
  caveats: string[];
  /** The norms in the order their footnotes first appear in the shown language. */
  norms: FaqNorm[];
}

/**
 * The answer in one language with its footnotes numbered for display (fix-review-01, A2): the
 * stored texts carry [[address]] markers; [1], [2]… are given here by first appearance, and the
 * list of norms follows the same order. Older answers with [n] markers are read through the
 * stored norm list first.
 */
export function numberFaq(answer: FaqAnswer, locale: string): NumberedFaq {
  const addrs = answer.norms.map((n) => n.address);
  const tx = (x: Tri | Partial<Record<Lang, string>>) => {
    const t = faqText(x, locale);
    return markerAddresses(t).length ? t : legacyToAddress(t, addrs);
  };
  const short = tx(answer.short_answer);
  const full = tx(answer.full_answer);
  const steps = answer.steps.map(tx);
  const caveats = answer.caveats.map(tx);
  const order = normOrder([short, full, ...steps, ...caveats], addrs);
  const byAddr = new Map(answer.norms.map((n) => [n.address, n]));
  const r = (t: string) => renderMarkers(t, order);
  return {
    short: r(short),
    full: r(full),
    steps: steps.map(r),
    caveats: caveats.map(r),
    norms: order.map((a) => byAddr.get(a)!),
  };
}
