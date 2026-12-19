import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { loadAct } from "@/lib/ai/context";
import { aiConfigured, readyTargets } from "@/lib/ai/client";
import { errorSummary, isAbort, llm } from "@/lib/ai/llm";
import { normText } from "@/lib/ai/norms";
import { CHECK_MEANING_SYSTEM } from "@/lib/ai/prompts/ask";
import { limited, requester } from "@/lib/ai/rate-limit";
import { CheckMeaningSchema } from "@/lib/ai/schema";
import { quoteMatches } from "@/lib/ai/verify";
import { parseAddress } from "@/lib/data/address";

// Step 13, optional: does the cited norm say what the document uses it for? Only a hint.
// The norm text is loaded here by address, never taken from the client. Fragments of the
// document go to the model and nowhere else: the log gets counters only.
const PER_WINDOW = Number(process.env.CHECK_MEANING_PER_10MIN ?? 10);
const MAX_ITEMS = 40;
const MAX_FRAGMENT = 800;
const NORM_CHARS = 2500;
const LANG_NAME = { hy: "Armenian", ru: "Russian", en: "English" } as const;

export async function POST(request: NextRequest) {
  if (!aiConfigured("check")) return Response.json({ error: "not_configured" }, { status: 503 });
  let body: { items?: unknown; locale?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const locale = routing.locales.find((l) => l === body.locale) ?? routing.defaultLocale;
  if (!Array.isArray(body.items) || !body.items.length)
    return Response.json({ error: "bad_request" }, { status: 400 });
  if (limited("check-meaning", await requester(request.headers), PER_WINDOW))
    return Response.json({ error: "rate_limited" }, { status: 429 });

  const items: { id: string; orig: string | number; fragment: string; norm: string }[] = [];
  for (const raw of body.items.slice(0, MAX_ITEMS)) {
    if (!raw || typeof raw !== "object") continue;
    const { id, address, fragment } = raw as Record<string, unknown>;
    if (
      (typeof id !== "string" && typeof id !== "number") ||
      typeof address !== "string" ||
      typeof fragment !== "string"
    )
      continue;
    const a = parseAddress(address);
    if (!a?.article) continue;
    const act = await loadAct(a.arlisId);
    if (!act) continue;
    const text = normText(act, a.article, a.part, a.point);
    if (!text) continue;
    items.push({
      id: String(id).slice(0, 40),
      orig: id,
      fragment: fragment.slice(0, MAX_FRAGMENT),
      norm: text.length > NORM_CHARS ? `${text.slice(0, NORM_CHARS)}…` : text,
    });
  }
  if (!items.length) return Response.json({ items: [] });

  const user = items
    .map(
      (it) =>
        `<item id="${it.id}">\n<fragment>\n${it.fragment}\n</fragment>\n<norm>\n${it.norm}\n</norm>\n</item>`,
    )
    .join("\n");
  const system = CHECK_MEANING_SYSTEM.replace("{lang}", LANG_NAME[locale]);
  const byId = new Map(items.map((it) => [it.id, it]));

  for (const t of readyTargets()) {
    try {
      const res = await llm(t).json({
        system,
        user,
        schema: CheckMeaningSchema,
        effort: "low",
        maxTokens: 6000,
        signal: request.signal,
      });
      if (!res) continue;
      const out = res.items
        .filter((r) => byId.has(r.id))
        .map((r) => ({
          id: byId.get(r.id)!.orig,
          verdict: r.verdict,
          note: r.note.trim(),
          // A quote that is not word for word in the norm is dropped (rule 1).
          quote: r.quote && quoteMatches(r.quote, byId.get(r.id)!.norm) ? r.quote.trim() : null,
        }));
      console.log(`[check-meaning] ${items.length} items, ${out.length} results`);
      return Response.json({ items: out });
    } catch (err) {
      if (isAbort(err, request.signal)) return new Response(null, { status: 499 });
      console.error(`[ai] ${t.label}: check meaning failed:`, errorSummary(err));
    }
  }
  return Response.json({ error: "failed" }, { status: 502 });
}
