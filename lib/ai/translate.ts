import "server-only";

// Translation of a text on request (step 07): a fragment selected on the site, or a user's own
// document. Long texts are cut at paragraph boundaries; each piece goes to the model chain with
// the glossary terms it contains. Numbers are checked: a piece whose numbers differ from the
// source, or with letters of another script, is retried with the next model and, failing that,
// shown with a warning.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Lang } from "../data/types";
import { queryLang } from "../search/engine";
import { readyTargets } from "./client";
import { type GlossaryTerm, scriptKept, usableFor } from "./translate-rules";
import { errorSummary, isAbort, llm } from "./llm";
import { TRANSLATE_SYSTEM } from "./prompts/ask";
import { TranslateSchema, type TranslateEvent } from "./schema";

type Term = GlossaryTerm;

const LANG_NAME: Record<Lang, string> = {
  hy: "Armenian",
  ru: "Russian",
  en: "English",
};
const PIECE = 3000;
const MAX_TERMS = 60;

const g = globalThis as { __glossary?: Promise<Term[]> };

function glossary(): Promise<Term[]> {
  g.__glossary ??= readFile(
    path.join(process.cwd(), "glossary", "terms.json"),
    "utf8",
  )
    .then((raw) => (JSON.parse(raw) as { terms: Term[] }).terms)
    .catch(() => []);
  return g.__glossary;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/և/g, "եւ")
    .replace(/[«»"'`՝։:,.;()[\]]/g, " ")
    .replace(/\s+/g, " ");

/** Words change their endings (Armenian, Russian): match each word by its beginning. */
function stemPattern(term: string): RegExp {
  const parts = norm(term)
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => {
      const keep = w.length > 4 ? Math.max(3, w.length - 2) : w.length;
      return (
        w.slice(0, keep).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\p{L}*"
      );
    });
  return new RegExp(`(?<!\\p{L})${parts.join("\\s+")}`, "u");
}

const patterns = new Map<string, RegExp>();
function matches(term: string, hay: string): boolean {
  let re = patterns.get(term);
  if (!re) {
    re = stemPattern(term);
    patterns.set(term, re);
  }
  return re.test(hay);
}

export async function termsFor(
  text: string,
  from: Lang,
  to: Lang,
): Promise<[string, string][]> {
  const hay = norm(text);
  const out: [string, string][] = [];
  const list = (await glossary())
    .filter((t) => usableFor(t, from, to))
    .sort((a, b) => b[from].length - a[from].length);
  for (const t of list) {
    if (matches(t[from], hay)) out.push([t[from], t[to]]);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

/** Act numbers in the form the official translations use (ՀՕ-239-Ն -> HO-239-N). */
export function requisites(text: string): string {
  return text
    .replace(/ՀՕ[-‐–]/g, "HO-")
    .replace(/ՍԴՈ[-‐–]?/g, "SDO-")
    .replace(/(?<=\d)[-‐–]Ն(?!\p{L})/gu, "-N");
}

const NUM = /\d+(?:[.,]\d+)*/g;

export function numbersKept(src: string, dst: string): boolean {
  const pool: string[] = dst.match(NUM) ?? [];
  for (const n of src.match(NUM) ?? []) {
    const i = pool.indexOf(n);
    const j = i < 0 ? pool.indexOf(n.replace(",", ".")) : i;
    if (j < 0) return false;
    pool.splice(j, 1);
  }
  return true;
}

/** Pieces of at most PIECE characters, cut between paragraphs (or sentences of a long one). */
export function pieces(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  const push = (s: string) => {
    if (cur && cur.length + s.length + 1 > PIECE) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n${s}` : s;
  };
  for (const para of text.split(/\n/)) {
    if (para.length <= PIECE) push(para);
    else for (const s of para.match(/[^.։:!?]+[.։:!?]*\s*/g) ?? [para]) push(s);
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function sourceLang(text: string): Lang {
  return queryLang(text);
}

export async function* translateText(
  text: string,
  to: Lang,
  signal?: AbortSignal,
): AsyncGenerator<TranslateEvent> {
  const from = sourceLang(text);
  const list = pieces(text);
  const targets = readyTargets();
  let usedTerms = 0;
  for (const [i, piece] of list.entries()) {
    const src = from === "hy" ? requisites(piece) : piece;
    const terms = await termsFor(piece, from, to);
    usedTerms += terms.length;
    const system =
      TRANSLATE_SYSTEM.replace(/\{from\}/g, LANG_NAME[from]).replace(
        /\{to\}/g,
        LANG_NAME[to],
      ) +
      (terms.length
        ? `\n\nGlossary (${LANG_NAME[from]} = ${LANG_NAME[to]}):\n${terms.map(([a, b]) => `${a} = ${b}`).join("\n")}`
        : "");
    let best: string | null = null;
    let checked = false;
    for (const t of targets) {
      try {
        const res = await llm(t).json({
          system,
          user: src,
          schema: TranslateSchema,
          effort: "low",
          maxTokens: 12000,
          signal,
        });
        if (!res?.translation.trim()) continue;
        best ??= res.translation.trim();
        // a piece is "checked" when its numbers match the source and it is in the target
        // script only; otherwise the next model is tried, and failing all, shown with a warning
        if (numbersKept(src, res.translation) && scriptKept(to, res.translation)) {
          best = res.translation.trim();
          checked = true;
          break;
        }
      } catch (err) {
        if (isAbort(err, signal)) throw err;
        console.error(`[ai] ${t.label}: translate failed:`, errorSummary(err));
      }
    }
    if (best === null) {
      yield { t: "error", code: "failed" };
      return;
    }
    yield { t: "chunk", i, n: list.length, text: best, checked };
  }
  yield { t: "done", from, to, terms: usedTerms };
}
