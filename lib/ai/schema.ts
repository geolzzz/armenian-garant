// Shapes exchanged with the model (validated with zod) and with the browser.
import { z } from "zod";
import type { Lang } from "../data/types";

/** Step 1: the question rewritten into search keywords. */
export const RewriteSchema = z.object({
  hy: z
    .array(z.string())
    .describe(
      "2–5 keyword queries in Armenian, in the vocabulary of Armenian legislation",
    ),
  other: z
    .array(z.string())
    .describe(
      "1–3 keyword queries in the language of the question (empty if it is Armenian)",
    ),
  codes: z
    .array(z.string())
    .describe(
      "Codes or laws the question most likely belongs to, by their Armenian title, e.g. ՔԱՂԱՔԱՑԻԱԿԱՆ ՕՐԵՆՍԳԻՐՔ",
    ),
  related: z
    .array(z.string())
    .describe(
      "5–8 short related search queries a lawyer might type next, in the language of the question",
    ),
  clarify: z
    .string()
    .describe(
      "One short clarifying question in the language of the question, ONLY if a key fact is missing without which the answer would be quite different (the user's role, a date, an amount, the type of contract); otherwise an empty string",
    ),
});
export type Rewrite = z.infer<typeof RewriteSchema>;

/** Step 2: the answer, before the citations are checked. */
export const AnswerSchema = z.object({
  answer_found: z
    .boolean()
    .describe("false when the provided norms do not answer the question"),
  short: z.string().describe("The answer in one to three sentences"),
  explanation: z
    .string()
    .describe(
      "Fuller explanation in plain language. Mark each statement about the law with the address of the norm it rests on in double brackets, like [[233594:art332:p1]].",
    ),
  citations: z
    .array(
      z.object({
        address: z
          .string()
          .describe(
            "Address of the norm exactly as given in the sources, e.g. 233594:art332:p1",
          ),
        quote: z
          .string()
          .describe(
            "A verbatim fragment of that norm's Armenian text, copied character for character",
          ),
      }),
    )
    .describe("Every norm marked in the text, with its quote"),
  caveats: z
    .array(z.string())
    .describe("What follows only from interpretation, exceptions, risks"),
  missing: z
    .array(z.string())
    .describe(
      "Facts the user should clarify, or what the provided norms do not cover",
    ),
  more_queries: z
    .array(z.string())
    .describe(
      "If the provided norms are not enough: Armenian keyword queries to search for more",
    ),
  practice: z
    .array(z.string())
    .optional()
    .describe(
      "Ids of the court positions from <practice> (like P1) the answer relies on; empty if none",
    ),
});
export type ModelAnswer = z.infer<typeof AnswerSchema>;

export interface VerifiedCitation {
  n: number;
  address: string;
  href: string;
  /** Citation with requisites in the question's language when a translation exists. */
  label: string;
  actTitle: string;
  quote: string;
  quoteLang: Lang;
  translation?: {
    lang: Lang;
    text: string;
    official: boolean | null;
    outdated: boolean;
  };
}

/** A legal position of the Court of Cassation shown with an answer (separately from norms). */
export interface PracticeRef {
  pid: string;
  /** The model relied on it ([P1] in the text); otherwise it is attached to a cited norm. */
  cited: boolean;
  href: string;
  court: string;
  date: string | null;
  caseNumber: string | null;
  address: string;
  text: string;
  textLang: Lang;
  quote: string;
}

export interface AskAnswer {
  id: string;
  question: string;
  lang: Lang;
  status: "ok" | "not_found";
  short: string;
  explanation: string;
  citations: VerifiedCitation[];
  caveats: string[];
  missing: string[];
  /** Citations dropped by the check (address missing, quote not in the text, act not in force). */
  rejected: number;
  /**
   * Every footnote was judged by a reviewer model against its norm (A2). False when the reviewer
   * could not be asked: the footnotes then passed only the quote check.
   */
  footnotesChecked?: boolean;
  /** Footnotes taken away because their norm does not support the statement. */
  footnotesRemoved?: number;
  /** Some text fields are not in the language of the question even after a retry (A1). */
  langMismatch?: boolean;
  /** Legal positions of the Court of Cassation (AI-extracted, unreviewed). */
  practice?: PracticeRef[];
  /** Date of the newest text in the base. */
  asOf: string;
  /** endpoint:model that wrote the answer (empty when nothing was found). */
  model: string;
}

export type AskEvent =
  | {
      t: "status";
      step: "rewrite" | "search" | "answer" | "verify" | "retry" | "recheck";
      n?: number;
    }
  | { t: "draft"; short: string; explanation: string }
  /** The question lacks a key fact: one clarifying question before answering. */
  | { t: "clarify"; question: string }
  | { t: "done"; answer: AskAnswer }
  | {
      t: "error";
      code:
        | "not_configured"
        | "rate_limited"
        | "bad_request"
        | "failed"
        | "refused";
    };

/** Search by meaning inside one document: the articles that answer, each with a reason. */
export const DocPickSchema = z.object({
  matches: z
    .array(
      z.object({
        article: z
          .string()
          .describe("Article number exactly as in the list, e.g. 332 or 13.1"),
        reason: z
          .string()
          .describe(
            "Why this article fits, one short line in the language of the question",
          ),
      }),
    )
    .describe("Up to 5 articles, the best first; empty if none fits"),
});
export type DocPick = z.infer<typeof DocPickSchema>;

export interface DocMatch {
  article: string;
  anchor: string;
  title: string;
  reason: string;
}

/** Translation of a piece of text (selection on the site, a user's own document). */
export const TranslateSchema = z.object({
  translation: z.string().describe("The full translation of the text"),
});

export type TranslateEvent =
  | { t: "chunk"; i: number; n: number; text: string; checked: boolean }
  | { t: "done"; from: Lang; to: Lang; terms: number }
  | {
      t: "error";
      code: "not_configured" | "rate_limited" | "bad_request" | "failed";
    };

export const CheckMeaningSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(["fits", "maybe_not"]),
      note: z.string(),
      quote: z.string().nullable(),
    }),
  ),
});
export type CheckMeaning = z.infer<typeof CheckMeaningSchema>;

/** fix-review-01, A2: does the norm of a footnote support the statement it stands at? */
export const ClaimCheckSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(["yes", "partial", "no"]),
      why: z.string(),
    }),
  ),
});
export type ClaimCheck = z.infer<typeof ClaimCheckSchema>;

// Step 16: comparison with Russian law.
const RfCiteSchema = z.object({ address: z.string(), quote: z.string() });
const RfRowSchema = z.object({
  text: z.string(),
  ra: z.array(RfCiteSchema).default([]),
  rf: z.array(RfCiteSchema).default([]),
});
export const CompareRfSchema = z.object({
  same: z.array(RfRowSchema).default([]),
  differences: z
    .array(
      RfRowSchema.extend({
        aspect: z
          .enum([
            "term",
            "amount",
            "subject",
            "condition",
            "consequence",
            "procedure",
            "other",
          ])
          .catch("other"),
      }),
    )
    .default([]),
  practical: z.array(RfRowSchema).default([]),
});
export type CompareRfModel = z.infer<typeof CompareRfSchema>;

// Step 17: contract risk analysis.
export const RiskDetectSchema = z.object({
  type: z.string().nullable().default(null),
  confidence: z.number().default(0),
});

export const RiskSchema = z.object({
  findings: z
    .array(
      z.object({
        kind: z.enum([
          "missing_essential",
          "imperative",
          "form",
          "unfavorable",
          "missing_protective",
          "unclear",
        ]),
        para: z.number().int().nullable().default(null),
        clause: z.string().nullable().default(null),
        checklist: z.string().nullable().default(null),
        address: z.string().nullable().default(null),
        quote: z.string().nullable().default(null),
        practice: z.boolean().default(false),
        explanation: z.string(),
        fix: z.string().nullable().default(null),
      }),
    )
    .default([]),
  summary: z.string().default(""),
  foreign_law: z.boolean().default(false),
});
export type RiskModel = z.infer<typeof RiskSchema>;

export const RiskWalkSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        verdict: z.enum(["ok", "violated", "not_agreed"]),
        para: z.number().int().nullable().default(null),
        clause: z.string().nullable().default(null),
        quote: z.string().nullable().default(null),
        explanation: z.string().default(""),
        fix: z.string().nullable().default(null),
      }),
    )
    .default([]),
});
export type RiskWalk = z.infer<typeof RiskWalkSchema>;
