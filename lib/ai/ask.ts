import "server-only";

// The AI lawyer, end to end: rewrite the question into keyword queries, retrieve articles, ask
// the model for a structured answer (streamed, so the text shows while it is written), check
// every citation, retry once with a wider search if nothing survives the check.
import { citation as citeNorm, type CiteAct } from "../cite";
import { dataSource } from "../data";
import type { Act, Lang } from "../data/types";
import { normAnchor } from "../search/citation";
import { styleOf } from "../xref/context";
import { loadAct, retrieve, sourcesForModel, type Source } from "./context";
import { readyTargets, type Target } from "./client";
import { errorSummary, isAbort, isRateLimited, llm } from "./llm";
import { normText } from "./norms";
import {
  practiceFor,
  practiceForModel,
  practiceRefs,
  type PracticeSource,
} from "./practice";
import { partialString } from "./partial-json";
import { ASK_SYSTEM } from "./prompts/ask";
import { KNOWN_ERRORS } from "./prompts/known-errors.gen";
import { rewriteQuestion } from "./rewrite";
import {
  AnswerSchema,
  type AskAnswer,
  type AskEvent,
  type ModelAnswer,
  type VerifiedCitation,
} from "./schema";
import {
  renumberMarkers,
  verifyCitations,
  type CheckedCitation,
} from "./verify";

export interface AskOptions {
  question: string;
  lang: Lang;
  locale: string;
  /** Limit retrieval to these acts (the "Ask AI" panel of a document card). */
  scope?: number[];
  /** Address of the article the question is about (233594:art15), put first. */
  focus?: string;
  /** "tax": the Tax Code and accounting acts rank first; "practice": the codes courts apply
   * most rank first and more legal positions of the Court of Cassation go to the model. */
  mode?: AskMode;
  /** false: never stop to ask a clarifying question (the answer card of the search page, a
   * question that already answers one). */
  mayClarify?: boolean;
  signal?: AbortSignal;
}

export type AskMode = "general" | "tax" | "practice";

// Tax Code, accounting, audit, customs, state duty, minimum wage, funded pensions (base ids).
const MODE_ACTS: Record<AskMode, number[]> = {
  general: [],
  tax: [109017, 137754, 137752, 169292, 487, 1457, 64546],
  // Codes the Court of Cassation applies most: civil, civil and administrative procedure, labour.
  practice: [29, 120057, 87705, 51],
};

const FIRST_ROUND = 30;
const SECOND_ROUND = 40;

/** Streams the answer; yields drafts, returns the parsed answer (null when it cannot be read). */
const ANSWER_LANG: Record<Lang, string> = {
  hy: "Armenian",
  ru: "Russian",
  en: "English",
};

async function* answer(
  t: Target,
  question: string,
  sources: Source[],
  practice: PracticeSource[],
  lang: Lang,
  signal?: AbortSignal,
): AsyncGenerator<AskEvent, ModelAnswer | "refused" | null> {
  const courts = practiceForModel(practice);
  // The sources are Armenian; without this a model tends to answer a Russian question in Armenian.
  const write = `Write "short", "explanation", "caveats" and "missing" in ${ANSWER_LANG[lang]}. Quotes stay in Armenian.`;
  const gen = llm(t).stream({
    // Typical errors found by the reviewing lawyer (step 12.3, scripts/verify/known_errors.py).
    system: KNOWN_ERRORS ? `${ASK_SYSTEM}\n\n${KNOWN_ERRORS}` : ASK_SYSTEM,
    user: `${sourcesForModel(sources)}${courts ? `\n\n${courts}` : ""}\n\n<question>\n${question}\n</question>\n\n${write}`,
    schema: AnswerSchema,
    effort: "medium",
    maxTokens: 32000,
    signal,
  });
  let last = 0;
  let shown = "";
  let res: IteratorResult<
    string,
    { parsed: ModelAnswer | null; refused: boolean }
  >;
  while (!(res = await gen.next()).done) {
    const now = Date.now();
    if (now - last < 120) continue;
    last = now;
    const short = partialString(res.value, "short");
    const explanation = partialString(res.value, "explanation");
    if (short + explanation !== shown) {
      shown = short + explanation;
      yield { t: "draft", short, explanation };
    }
  }
  return res.value.refused ? "refused" : res.value.parsed;
}

function citeActFor(act: Act, lang: Lang, translation: Act | null): CiteAct {
  const shown = translation ?? act;
  return {
    lang: shown.lang,
    title: shown.title,
    number: act.number || null,
    adopted: act.dates.adopted,
    base: act.base_id ?? act.arlis_id,
    style: styleOf(act),
  };
}

async function present(
  c: CheckedCitation,
  n: number,
  lang: Lang,
  locale: string,
): Promise<VerifiedCitation> {
  const trId = lang !== "hy" ? c.act.translations?.[lang] : null;
  const tr = trId ? await loadAct(trId) : null;
  const trText = tr ? normText(tr, c.article, c.part, c.point) : null;
  const norm = { article: c.article, part: c.part, point: c.point };
  return {
    n,
    address: c.address,
    href: `/${locale}/acts/${c.act.arlis_id}#${normAnchor(c.article, c.part, c.point)}`,
    label: citeNorm(norm, citeActFor(c.act, lang, trText ? tr : null)),
    actTitle: (trText && tr ? tr.title : c.act.title) ?? "",
    quote: c.quote,
    quoteLang: c.act.lang,
    translation:
      tr && trText
        ? {
            lang: tr.lang,
            text: trText.length > 700 ? `${trText.slice(0, 700)}…` : trText,
            official: tr.translation_official,
            outdated: tr.translation_outdated ?? false,
          }
        : undefined,
  };
}

async function baseDate(): Promise<string> {
  const list = await dataSource.getActList({ lang: "hy", limit: 100_000 });
  return list.items
    .reduce((m, a) => (a.fetched_at > m ? a.fetched_at : m), "")
    .slice(0, 10);
}

export async function* ask(o: AskOptions): AsyncGenerator<AskEvent> {
  const today = new Date().toISOString().slice(0, 10);
  const id = crypto.randomUUID();
  const targets = readyTargets();

  yield { t: "status", step: "rewrite" };
  const rw = await rewriteQuestion(o.question, o.signal, targets);
  if (o.mayClarify !== false && rw?.clarify?.trim()) {
    yield { t: "clarify", question: rw.clarify.trim() };
    return;
  }
  let queries = [
    ...(rw?.hy ?? []),
    ...(rw?.other ?? []),
    ...(rw?.codes ?? []),
    o.question,
  ];

  let rejected = 0;
  let tried = 0;
  let lastError: unknown = null;
  let refused = false;
  // Models that gave a readable answer in round 1; round 2 (wider search) asks the first of them.
  const readable: Target[] = [];
  for (const round of [1, 2]) {
    const chain = round === 1 ? targets : readable.slice(0, 1);
    if (!chain.length) break;
    if (round === 2) yield { t: "status", step: "retry" };
    else yield { t: "status", step: "search" };
    const sources = await retrieve(queries, o.question, {
      lang: o.lang,
      limit: round === 1 ? FIRST_ROUND : SECOND_ROUND,
      today,
      scope: o.scope,
      focus: o.focus,
      prefer: MODE_ACTS[o.mode ?? "general"],
    });
    yield { t: "status", step: "answer", n: sources.length };
    if (!sources.length) break;
    const practice = await practiceFor(sources, o.mode === "practice" ? 10 : 6);

    const moreQueries: string[] = [];
    for (const target of chain) {
      if (tried++ && round === 1) yield { t: "status", step: "recheck" };
      let model: ModelAnswer | "refused" | null;
      try {
        const gen = answer(
          target,
          o.question,
          sources,
          practice,
          o.lang,
          o.signal,
        );
        let res: IteratorResult<AskEvent, ModelAnswer | "refused" | null>;
        while (!(res = await gen.next()).done) yield res.value;
        model = res.value;
      } catch (err) {
        if (isAbort(err, o.signal)) throw err;
        console.error(`[ask] ${target.label}: failed:`, errorSummary(err));
        lastError = err;
        continue;
      }
      if (model === "refused") {
        refused = true;
        continue;
      }
      if (!model) continue;
      if (round === 1) readable.push(target);

      yield { t: "status", step: "verify" };
      const checked = await verifyCitations(model.citations, loadAct, today);
      rejected += checked.rejected.length;
      if (checked.rejected.length)
        console.warn(
          `[ask] ${target.label}: rejected citations`,
          JSON.stringify(
            checked.rejected.map((r) => ({
              ...r,
              quote: model.citations[r.n - 1]?.quote.slice(0, 160),
            })),
          ),
        );

      if (checked.kept.length) {
        const citations = await Promise.all(
          checked.kept.map((c, i) => present(c, i + 1, o.lang, o.locale)),
        );
        const keptOld = checked.kept.map((c) => c.n);
        yield {
          t: "done",
          answer: {
            id,
            question: o.question,
            lang: o.lang,
            status: "ok",
            short: renumberMarkers(model.short, keptOld),
            explanation: renumberMarkers(model.explanation, keptOld),
            citations,
            caveats: model.caveats.map((x) => renumberMarkers(x, keptOld)),
            missing: model.missing.map((x) => renumberMarkers(x, keptOld)),
            rejected,
            practice: practiceRefs(
              practice,
              model.practice ?? [],
              checked.kept.map((c) => c.address),
              o.locale,
            ),
            asOf: await baseDate(),
            model: target.label,
          },
        };
        return;
      }
      moreQueries.push(...model.more_queries);
    }
    // Nothing survived: one more round with the queries the models asked for and a wider net.
    queries = [...new Set([...moreQueries, ...queries])];
  }

  // No model could be asked at all: report the failure instead of "not found".
  if (!readable.length && (lastError || refused)) {
    if (refused && !lastError) yield { t: "error", code: "refused" };
    else
      yield {
        t: "error",
        code: isRateLimited(lastError) ? "rate_limited" : "failed",
      };
    return;
  }

  const answerNotFound: AskAnswer = {
    id,
    question: o.question,
    lang: o.lang,
    status: "not_found",
    short: "",
    explanation: "",
    citations: [],
    caveats: [],
    missing: [],
    rejected,
    asOf: await baseDate(),
    model: "",
  };
  yield { t: "done", answer: answerNotFound };
}
