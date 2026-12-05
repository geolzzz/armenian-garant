import "server-only";

// fix-review-01, A2: a reviewer model judges every pair "statement — norm of its footnote".
// One call per answer with all its pairs; a pair judged "no" loses its footnote.
import type { Act } from "../data/types";
import { parseAddress } from "../data/address";
import { readyTargets } from "./client";
import { errorSummary, isAbort, llm } from "./llm";
import type { Claim } from "./markers";
import { normText } from "./norms";
import { CLAIM_SYSTEM } from "./prompts/ask";
import { ClaimCheckSchema } from "./schema";

export type ClaimVerdict = "yes" | "partial" | "no";

export interface JudgedClaim extends Claim {
  verdict: ClaimVerdict;
  why: string;
}

const NORM_CHARS = 2500;
const MAX_CLAIMS = 40;

/**
 * Verdicts for the claims, or null when no reviewer model answered (the caller must then not
 * say that the footnotes were checked).
 */
export async function judgeClaims(
  claims: Claim[],
  loadAct: (id: number) => Promise<Act | null>,
  signal?: AbortSignal,
  /** Text of a norm by address, for addresses outside the Armenian base (rf:…, step 16). */
  textOf?: (address: string) => Promise<string | null>,
  system: string = CLAIM_SYSTEM,
): Promise<JudgedClaim[] | null> {
  if (!claims.length) return [];
  const list = claims.slice(0, MAX_CLAIMS);
  const blocks: string[] = [];
  for (const [i, c] of list.entries()) {
    const own = textOf ? await textOf(c.address) : undefined;
    const a =
      own === undefined || own === null ? parseAddress(c.address) : null;
    const act = a?.article ? await loadAct(a.arlisId) : null;
    const text =
      own ??
      (act && a?.article ? normText(act, a.article, a.part, a.point) : null);
    const norm =
      text && text.length > NORM_CHARS
        ? `${text.slice(0, NORM_CHARS)}…`
        : (text ?? "");
    blocks.push(
      `<item id="c${i}">\n<statement>\n${c.sentence}\n</statement>\n<norm address="${c.address}">\n${norm}\n</norm>\n</item>`,
    );
  }
  for (const t of readyTargets()) {
    try {
      const res = await llm(t).json({
        system,
        user: blocks.join("\n"),
        schema: ClaimCheckSchema,
        effort: "low",
        maxTokens: 6000,
        signal,
      });
      if (!res) continue;
      const byId = new Map(res.items.map((r) => [r.id, r]));
      // A pair the reviewer skipped counts as unchecked, never as supported.
      if (list.some((_, i) => !byId.has(`c${i}`))) continue;
      return list.map((c, i) => {
        const r = byId.get(`c${i}`)!;
        return { ...c, verdict: r.verdict, why: r.why.trim() };
      });
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[claims] ${t.label}: failed:`, errorSummary(err));
    }
  }
  return null;
}
