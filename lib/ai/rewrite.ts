import "server-only";

// Step 1 of the AI lawyer and of the AI search: the question rewritten into keyword queries in
// the vocabulary of Armenian legislation.
import { readyTargets, type Target } from "./client";
import { errorSummary, isAbort, llm } from "./llm";
import { REWRITE_SYSTEM } from "./prompts/ask";
import { RewriteSchema, type Rewrite } from "./schema";

/** The first model in the chain that rewrites the question; null if none can. */
export async function rewriteQuestion(
  question: string,
  signal?: AbortSignal,
  targets: Target[] = readyTargets(),
): Promise<Rewrite | null> {
  for (const t of targets) {
    try {
      const res = await llm(t).json({
        system: REWRITE_SYSTEM,
        user: question,
        schema: RewriteSchema,
        effort: "low",
        maxTokens: 4000,
        signal,
      });
      if (res) return res;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[ai] ${t.label}: rewrite failed:`, errorSummary(err));
    }
  }
  // Without the rewrite the question's own words still go to the index.
  return null;
}
