import "server-only";

// The text of an act rendered to HTML strings, cut into chunks of roughly equal size.
// A code of 1,500 articles is 4–5 MB of markup: rendered as React elements it travels twice
// (HTML and the RSC payload) and hydrates slowly. Here the page sends the first chunk and the
// browser fetches the rest as plain HTML (app/api/acts/[id]/html), so the card opens at once.
// Anchors follow the norm address: art-15, art-15-p2, art-15-p2-pt3, body-p4, annex-1.
import type { Act, Part, StructureNode } from "./data/types";
import { nodeId, nodeLabel } from "../components/act/labels";
import { displayCase } from "../components/titles";
import { findDecisionLinks, type DecisionIndex } from "./xref/decisions";
import { linkRefs, type XrefContext } from "./xref/resolve";
import { readNotes, type NoteFacts } from "./act-notes";

/** Interface strings the HTML needs, raw (with {date}, {act}, {n} placeholders). */
export interface ActHtmlLabels {
  repealed: string;
  annexes: string;
  onArlis: string;
  decisionLink: string;
  plaqueRepealed: string;
  plaqueWording: string;
  plaqueAmended: string;
  plaqueFuture: string;
  plaqueUntil: string;
  plaqueUnconstitutional: string;
  prevEdition: string;
  hubMentions: string;
  hubChanges: string;
  hubPractice: string;
}

const LABEL_KEYS: (keyof ActHtmlLabels)[] = [
  "repealed",
  "annexes",
  "onArlis",
  "decisionLink",
  "plaqueRepealed",
  "plaqueWording",
  "plaqueAmended",
  "plaqueFuture",
  "plaqueUntil",
  "plaqueUnconstitutional",
  "prevEdition",
  "hubMentions",
  "hubChanges",
  "hubPractice",
];

/** Labels from the "Act" messages of a locale (pages and the chunk route share this). */
export function actHtmlLabels(
  messages: Record<string, unknown>,
): ActHtmlLabels {
  return Object.fromEntries(
    LABEL_KEYS.map((k) => [k, String(messages[k] ?? k)]),
  ) as unknown as ActHtmlLabels;
}

/** What the text shows around articles besides the act itself. */
export interface ActHtmlExtras {
  /** Articles citing each article (lib/xref/backlinks.ts). */
  citations: Map<string, number>;
  /** Court decisions citing each article (public/data/practice/by_norm). */
  practice?: Map<string, number>;
  /** ISO date that decides which adopted changes are still ahead. */
  today: string;
  /** Court decisions that references in the text can open (lib/xref/decisions.ts). */
  decisions?: DecisionIndex;
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const LINK =
  "text-primary underline decoration-[color-mix(in_srgb,var(--primary)_35%,transparent)] underline-offset-[3px] hover:decoration-current";

interface Env {
  act: Act;
  xref: XrefContext;
  locale: string;
  labels: ActHtmlLabels;
  extras: ActHtmlExtras;
  /** Changing act number -> its ARLIS id and the edition in force before it. */
  editions: Map<string, { changing: number | null; previous: number | null }>;
}

const ARLIS = "https://www.arlis.am/hy/acts/";

function fill(label: string, vars: Record<string, string | number>): string {
  return label.replace(/\{(\w+)\}/g, (_, k) => esc(String(vars[k] ?? "")));
}

const dmy = (iso: string) => iso.split("-").reverse().join(".");

/** The editions of the act keyed by the number of the act that made each of them. */
function editionIndex(act: Act): Env["editions"] {
  const list = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const out: Env["editions"] = new Map();
  let previous: number | null = null;
  for (const e of list) {
    const num = e.changing_act
      ?.replace(/^[\d.]+,\s*/, "")
      .replace(/,$/, "")
      .trim();
    if (num && !out.has(num))
      out.set(num, { changing: e.changing_act_id ?? null, previous });
    if (e.consolidated_id) previous = e.consolidated_id;
  }
  return out;
}

const ext = (href: string, text: string, title: string) =>
  `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(title)}" class="${LINK} decoration-dotted">${text}</a>`;

const PLAQUE =
  "plaque flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-l-[3px] px-3 py-1.5 font-sans text-[13px] leading-snug";

/** Status plaques under an article title: repealed, new wording, amended, adopted for later, unconstitutional. */
function plaques(facts: NoteFacts, repealed: boolean, env: Env): string {
  const L = env.labels;
  const actLink = (num: string) => {
    const e = env.editions.get(num);
    return e?.changing
      ? ext(`${ARLIS}${e.changing}`, esc(num), L.onArlis)
      : esc(num);
  };
  const prev = (num: string) => {
    const e = env.editions.get(num);
    return e?.previous
      ? ext(`${ARLIS}${e.previous}`, esc(L.prevEdition), L.onArlis)
      : "";
  };
  let h = "";
  const line = (tone: string, text: string, extra = "") =>
    `<p data-norm-skip data-plaque="${tone}" class="${PLAQUE}">${text}${extra ? `<span class="text-muted">·</span>${extra}` : ""}</p>`;
  for (const u of facts.unconstitutional)
    h += line(
      "danger",
      `${fill(L.plaqueUnconstitutional, { date: dmy(u.date) })} ${actLink(u.act)}`,
    );
  for (const f of facts.future)
    h += line(
      "warn",
      fill(f.until ? L.plaqueUntil : L.plaqueFuture, { date: dmy(f.date) }) +
        (f.act ? ` ${actLink(f.act)}` : ""),
    );
  const last = facts.changes[facts.changes.length - 1];
  const gone = facts.changes.filter((c) => c.kind === "repealed").pop();
  if (repealed && gone)
    h += line(
      "danger",
      `${fill(L.plaqueRepealed, { date: dmy(gone.date) })} ${actLink(gone.act)}`,
      prev(gone.act),
    );
  else if (last && last.kind !== "repealed")
    h += line(
      "info",
      `${fill(last.kind === "wording" ? L.plaqueWording : L.plaqueAmended, {
        date: dmy(last.date),
      })} ${actLink(last.act)}`,
      prev(last.act),
    );
  return h ? `<div class="mb-3 flex flex-col gap-1">${h}</div>` : "";
}

/** Text with references turned into links. */
function linked(text: string, env: Env, article?: string): string {
  const decisions = env.extras.decisions
    ? findDecisionLinks(text, env.extras.decisions)
    : [];
  // A decision we hold beats a link to the same number on arlis.am.
  const norms = linkRefs(text, env.xref, article).filter(
    (l) => !decisions.some((d) => d.start < l.end && l.start < d.end),
  );
  const links = [
    ...norms,
    ...decisions.map((d) => ({ ...d, kind: "decision" as const })),
  ].sort((a, b) => a.start - b.start);
  if (!links.length) return esc(text);
  let out = "";
  let at = 0;
  for (const l of links) {
    out += esc(text.slice(at, l.start));
    const label = esc(text.slice(l.start, l.end));
    if (l.kind === "decision")
      out += `<a href="/${env.locale}${esc(l.href)}" title="${esc(env.labels.decisionLink)}" class="${LINK}" data-xref="decision">${label}</a>`;
    else if (l.kind === "external")
      out += `<a href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" title="${esc(env.labels.onArlis)}" class="${LINK} decoration-dotted">${label}</a>`;
    else if (l.kind === "internal")
      out += `<a href="/${env.locale}${esc(l.href)}" class="${LINK}">${label}</a>`;
    else out += `<a href="${esc(l.href)}" class="${LINK}">${label}</a>`;
    at = l.end;
  }
  return out + esc(text.slice(at));
}

function parts(
  list: Part[],
  prefix: string,
  env: Env,
  article?: string,
): string {
  let h = `<div class="flex flex-col gap-3">`;
  for (const p of list) {
    h += `<div id="${prefix}-p${esc(p.number)}" data-norm><p class="whitespace-pre-line">`;
    if (p.numbered !== false)
      h += `<span data-norm-handle data-norm-skip class="text-primary mr-1.5 font-semibold">${esc(p.number)}.</span>`;
    h += `${linked(p.text, env, article)}</p>`;
    if (p.points?.length) {
      h += `<ol class="mt-2 flex list-none flex-col gap-1.5 pl-4 sm:pl-6">`;
      for (const pt of p.points) {
        h += `<li id="${prefix}-p${esc(p.number)}-pt${esc(pt.number)}" data-norm><span data-norm-handle data-norm-skip class="text-primary mr-1.5 font-medium">${esc(pt.number)})</span><span class="whitespace-pre-line">${linked(pt.text, env, article)}</span>`;
        if (pt.subpoints?.length) {
          h += `<ol class="mt-1.5 flex list-none flex-col gap-1 pl-4 sm:pl-6">`;
          for (const sp of pt.subpoints)
            h += `<li><span class="text-primary mr-1.5">${esc(sp.number)})</span><span class="whitespace-pre-line">${linked(sp.text, env, article)}</span></li>`;
          h += `</ol>`;
        }
        h += `</li>`;
      }
      h += `</ol>`;
    }
    h += `</div>`;
  }
  return h + `</div>`;
}

function article(node: StructureNode, id: string, env: Env): string {
  const repealed = node.status === "repealed";
  const hy = env.act.lang === "hy";
  const facts =
    hy && node.notes?.length ? readNotes(node.notes, env.extras.today) : null;
  let h = `<article id="${id}" data-norm aria-labelledby="${id}-h" class="py-5 [contain-intrinsic-size:auto_320px] [content-visibility:auto] md:grid md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-x-6 ${repealed ? "text-muted" : ""}">`;
  h += `<a href="#${id}" data-norm-handle data-norm-skip class="text-primary num mb-1 block font-sans text-sm font-semibold hover:underline md:mb-0 md:pt-1 md:text-right">${esc(nodeLabel(node, env.act.lang))}</a>`;
  h += `<div class="min-w-0"><h4 id="${id}-h" class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-sans text-[17px] leading-snug"><span class="font-semibold">${esc(node.title ?? "")}</span>`;
  if (repealed)
    h += `<span data-norm-skip class="bg-danger-soft text-danger inline-flex items-center gap-1.5 rounded-[3px] border border-transparent px-1.5 text-xs leading-5 font-medium whitespace-nowrap">${esc(env.labels.repealed)}</span>`;
  h += `</h4>`;

  // One line of counters under the title; items without anything are left out.
  const cites = env.extras.citations.get(node.number) ?? 0;
  const changes = facts?.changes.length ?? 0;
  const hub: string[] = [];
  const hubBtn = (what: string, text: string, controls?: string) =>
    `<button type="button" data-hub="${what}" data-article="${esc(node.number)}"${controls ? ` aria-controls="${controls}" aria-expanded="false"` : ""} class="text-primary hover:underline">${text}</button>`;
  const practice = env.extras.practice?.get(node.number) ?? 0;
  if (practice)
    hub.push(hubBtn("practice", fill(env.labels.hubPractice, { n: practice })));
  if (cites)
    hub.push(hubBtn("mentions", fill(env.labels.hubMentions, { n: cites })));
  if (hy && node.notes?.length)
    hub.push(
      hubBtn(
        "changes",
        fill(env.labels.hubChanges, { n: changes || node.notes.length }),
        `${id}-notes`,
      ),
    );
  if (hub.length)
    h += `<div data-norm-skip class="num mb-3 flex flex-wrap gap-x-4 gap-y-1 font-sans text-[13px]">${hub.join("")}</div>`;
  if (facts) h += plaques(facts, repealed, env);

  for (const x of node.intro ?? [])
    h += `<p class="mb-2 whitespace-pre-line">${linked(x, env, node.number)}</p>`;
  if (node.parts?.length) h += parts(node.parts, id, env, node.number);
  if (node.notes?.length) {
    // The Armenian notes are summed up by the plaques and open from the counter.
    h += `<div data-norm-skip id="${id}-notes"${hy ? " hidden" : ""} class="text-muted mt-3 flex flex-col gap-0.5 font-sans text-xs">`;
    for (const n of node.notes) h += `<p>${linked(n, env, node.number)}</p>`;
    h += `</div>`;
  }
  return h + `</div></article>`;
}

/** Sections and chapters are flat headings, so that chunks can be cut anywhere between blocks. */
function blocks(nodes: StructureNode[], path: string, env: Env, out: string[]) {
  nodes.forEach((n, i) => {
    const p = path ? `${path}.${i}` : String(i);
    const id = nodeId(n, p);
    if (n.kind === "article") {
      out.push(article(n, id, env));
      return;
    }
    const tag = n.kind === "section" ? "h2" : "h3";
    const cls =
      n.kind === "section"
        ? "border-fg mt-10 mb-2 border-y-2 py-3 font-sans md:ml-[7.5rem]"
        : "border-border mt-8 mb-1 border-b pb-2 font-sans md:ml-[7.5rem]";
    let h = `<${tag} id="${id}" class="${cls}"><span class="text-muted block text-sm font-medium">${esc(nodeLabel(n, env.act.lang))}</span><span class="display block text-xl">${esc(displayCase(n.title ?? "", env.act.lang))}</span></${tag}>`;
    for (const x of n.intro ?? [])
      h += `<p class="text-muted my-2 text-sm whitespace-pre-line md:ml-[7.5rem]">${linked(x, env)}</p>`;
    out.push(h);
    blocks(n.children ?? [], p, env, out);
  });
}

function allBlocks(env: Env): string[] {
  const { act } = env;
  const out: string[] = [];
  if (act.preamble.length)
    out.push(
      `<div class="text-muted mb-4 flex flex-col gap-1 text-sm md:ml-[7.5rem]">${act.preamble.map((x) => `<p class="whitespace-pre-line">${esc(x)}</p>`).join("")}</div>`,
    );
  blocks(act.structure, "", env, out);
  // Acts without articles: each paragraph is a block of its own.
  for (const p of act.parts) out.push(parts([p], "body", env));
  if (act.annexes.length) {
    out.push(
      `<h2 id="annexes" class="border-border mt-10 mb-4 border-t pt-6 font-sans text-lg font-semibold">${esc(env.labels.annexes)}</h2>`,
    );
    act.annexes.forEach((a, i) =>
      out.push(
        `<div id="annex-${i + 1}" class="mb-6"><h3 class="mb-2 font-sans font-semibold">${esc(a.title)}</h3><p class="whitespace-pre-line">${esc(a.text)}</p></div>`,
      ),
    );
  }
  return out;
}

/** About this much markup per chunk; the first chunk is smaller, so the page paints sooner. */
const FIRST = 120_000;
const NEXT = 400_000;

function cut(blocksHtml: string[]): string[] {
  const chunks: string[] = [];
  let cur = "";
  for (const b of blocksHtml) {
    const limit = chunks.length === 0 ? FIRST : NEXT;
    if (cur && cur.length + b.length > limit) {
      chunks.push(cur);
      cur = "";
    }
    cur += b;
  }
  if (cur || chunks.length === 0) chunks.push(cur);
  return chunks;
}

// Rendering a code takes a few hundred milliseconds; keep recent results per process.
const cache = new Map<string, string[]>();

export function actHtmlChunks(
  act: Act,
  xref: XrefContext,
  locale: string,
  labels: ActHtmlLabels,
  extras: ActHtmlExtras,
): string[] {
  const key = `${act.arlis_id}:${act.fetched_at}:${locale}:${extras.today}:${extras.citations.size}:${extras.decisions?.cc.size ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const chunks = cut(
    allBlocks({
      act,
      xref,
      locale,
      labels,
      extras,
      editions: editionIndex(act),
    }),
  );
  cache.set(key, chunks);
  if (cache.size > 40) cache.delete(cache.keys().next().value!);
  return chunks;
}

/**
 * Table of contents as HTML: sections and chapters fold (<details>), articles are links.
 * Data attributes feed the filter (TocPanel) without sending the structure twice.
 */
/** Titles of a translation's structure by node path ("chapter:1/article:5"), for the contents. */
function translatedTitles(tr: Act): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (nodes: StructureNode[], path: string) => {
    for (const n of nodes) {
      const key = n.kind === "article" ? `article:${n.number}` : `${path}${n.kind}:${n.number}/`;
      if (n.title) out.set(key, n.title);
      if (n.children?.length) walk(n.children, n.kind === "article" ? path : key);
    }
  };
  walk(tr.structure ?? [], "");
  return out;
}

/**
 * Contents of the act. With `tr` (a translation into the interface language, fix-review-01 B1)
 * the labels and titles are the translation's where it has them; titles are shown in normal case.
 */
export function tocHtml(act: Act, tr?: Act | null): string {
  const lang = tr?.lang ?? act.lang;
  const titles = tr ? translatedTitles(tr) : null;
  const walk = (
    nodes: StructureNode[],
    path: string,
    depth: number,
    keyPath = "",
  ): string => {
    let h = `<ul class="flex flex-col${depth ? " border-border ml-2 border-l pl-2" : ""}">`;
    nodes.forEach((n, i) => {
      const p = path ? `${path}.${i}` : String(i);
      const id = nodeId(n, p);
      const key = n.kind === "article" ? `article:${n.number}` : `${keyPath}${n.kind}:${n.number}/`;
      const own = titles?.get(key);
      const label = esc(nodeLabel(n, own || !titles ? lang : act.lang));
      const title = own
        ? `<span lang="${lang}">${esc(displayCase(own, lang))}</span>`
        : esc(displayCase(n.title ?? "", act.lang));
      const repealed =
        n.status === "repealed" ? " line-through opacity-60" : "";
      if (n.kind === "article") {
        h += `<li><a href="#${id}" data-toc data-kind="article" data-num="${esc(n.number)}" class="toc-link text-muted block rounded-[3px] px-2 py-1 text-[13px] leading-snug${repealed}"><span class="text-primary font-medium">${label}</span> <span data-title>${title}</span></a></li>`;
        return;
      }
      const kids = n.children?.length ? walk(n.children, p, depth + 1, key) : "";
      h += `<li><details data-toc-group><summary class="toc-link flex cursor-pointer list-none items-start gap-1 rounded-[3px] px-1 py-1 text-[13px] leading-snug"><span aria-hidden="true" class="toc-caret text-muted mt-px w-3 shrink-0 text-[10px]">▸</span><a href="#${id}" data-toc data-kind="${n.kind}" data-num="${esc(n.number)}" class="min-w-0 font-medium${repealed}"><span>${label}</span><span data-title class="block text-xs font-normal opacity-80">${title}</span></a></summary>${kids}</details></li>`;
    });
    return h + `</ul>`;
  };
  return walk(act.structure, "", 0);
}
