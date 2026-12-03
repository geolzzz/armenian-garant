import "server-only";

// The AI lawyer, end to end: rewrite the question into keyword queries, retrieve articles, ask
// the model for a structured answer (streamed, so the text shows while it is written), check
// every citation, retry once with a wider search if nothing survives the check.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { citation as citeNorm, type CiteAct } from "../cite";
import { dataSource } from "../data";
import type { Act, Lang } from "../data/types";
import { normAnchor } from "../search/citation";
import { styleOf } from "../xref/context";
import { aiClient, aiModel, fallbackParams } from "./client";
import { loadAct, retrieve, sourcesForModel, type Source } from "./context";
import { normText } from "./norms";
import { partialString } from "./partial-json";
import { ASK_SYSTEM, REWRITE_SYSTEM } from "./prompts/ask";
import {
  AnswerSchema,
  RewriteSchema,
  type AskAnswer,
  type AskEvent,
  type ModelAnswer,
  type Rewrite,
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
  signal?: AbortSignal;
}

const FIRST_ROUND = 30;
const SECOND_ROUND = 40;

async function rewrite(
  question: string,
  signal?: AbortSignal,
): Promise<Rewrite | null> {
  try {
    const res = await aiClient().messages.parse(
      {
        model: aiModel(),
        max_tokens: 4000,
        system: REWRITE_SYSTEM,
        output_config: {
          effort: "low",
          format: zodOutputFormat(RewriteSchema),
        },
        messages: [{ role: "user", content: question }],
      },
      { signal },
    );
    return res.parsed_output;
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError) throw err;
    // Without the rewrite the question's own words still go to the index.
    console.error(
      "[ask] rewrite failed",
      err instanceof Anthropic.APIError ? err.status : err,
    );
    return null;
  }
}

/** Streams the answer; yields drafts, returns the parsed answer (null when it cannot be read). */
async function* answer(
  question: string,
  sources: Source[],
  signal?: AbortSignal,
): AsyncGenerator<AskEvent, ModelAnswer | "refused" | null> {
  const model = aiModel();
  const stream = aiClient().beta.messages.stream(
    {
      model,
      max_tokens: 32000,
      system: ASK_SYSTEM,
      thinking: { type: "adaptive" },
      output_config: {
        effort: "medium",
        format: betaZodOutputFormat(AnswerSchema),
      },
      messages: [
        {
          role: "user",
          content: `${sourcesForModel(sources)}\n\n<question>\n${question}\n</question>`,
        },
      ],
      ...fallbackParams(model),
    },
    { signal },
  );
  let json = "";
  let last = 0;
  let shown = "";
  for await (const event of stream) {
    if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      json += event.delta.text;
      const now = Date.now();
      if (now - last > 120) {
        last = now;
        const short = partialString(json, "short");
        const explanation = partialString(json, "explanation");
        if (short + explanation !== shown) {
          shown = short + explanation;
          yield { t: "draft", short, explanation };
        }
      }
    }
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") return "refused";
  if (final.parsed_output) return final.parsed_output;
  console.error("[ask] answer not parsed, stop_reason:", final.stop_reason);
  return null;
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

  yield { t: "status", step: "rewrite" };
  const rw = await rewrite(o.question, o.signal);
  let queries = [
    ...(rw?.hy ?? []),
    ...(rw?.other ?? []),
    ...(rw?.codes ?? []),
    o.question,
  ];

  let rejected = 0;
  for (const round of [1, 2]) {
    if (round === 2) yield { t: "status", step: "retry" };
    else yield { t: "status", step: "search" };
    const sources = await retrieve(queries, o.question, {
      lang: o.lang,
      limit: round === 1 ? FIRST_ROUND : SECOND_ROUND,
      today,
      scope: o.scope,
    });
    yield { t: "status", step: "answer", n: sources.length };
    if (!sources.length) break;

    const gen = answer(o.question, sources, o.signal);
    let res: IteratorResult<AskEvent, ModelAnswer | "refused" | null>;
    while (!(res = await gen.next()).done) yield res.value;
    const model = res.value;
    if (model === "refused") {
      yield { t: "error", code: "refused" };
      return;
    }
    if (!model) break;

    yield { t: "status", step: "verify" };
    const checked = await verifyCitations(model.citations, loadAct, today);
    rejected += checked.rejected.length;
    if (checked.rejected.length)
      console.warn(
        "[ask] rejected citations",
        JSON.stringify(checked.rejected),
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
          asOf: await baseDate(),
        },
      };
      return;
    }
    // Nothing survived: one more round with the queries the model asked for and a wider net.
    queries = [...model.more_queries, ...queries];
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
  };
  yield { t: "done", answer: answerNotFound };
}
