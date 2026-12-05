import "server-only";

// Step 16: an Armenian norm next to the corresponding Russian ones, with what is the same, what
// differs and what follows in practice. Every row cites both laws; a citation is shown only if its
// address exists (in our base or in the Russian working set) and its quote is a verbatim part of
// that norm, and the Armenian edition is in force. Then a reviewer model checks that each cited
// norm supports its statement (A2); a row that loses its support on either side is dropped.
import { getRfArticles, getRfConcordance } from "../data";
import { parseAddress } from "../data/address";
import type { Act, Lang, RfArticle, StructureNode } from "../data/types";
import { judgeClaims } from "./claims";
import { readyTargets } from "./client";
import { loadAct } from "./context";
import { isInLang, LANG_NAME } from "./lang";
import { errorSummary, isAbort, llm } from "./llm";
import { articleForModel, findArticle, inForce, normText } from "./norms";
import { COMPARE_CLAIM_SYSTEM, COMPARE_RF_SYSTEM } from "./prompts/compare-rf";
import { CompareRfSchema, type CompareRfModel } from "./schema";
import { quoteMatches, repairQuote } from "./verify";

export type RfAspect =
  | "term"
  | "amount"
  | "subject"
  | "condition"
  | "consequence"
  | "procedure"
  | "other";

export interface RfCite {
  address: string;
  quote: string;
}

export interface RfRow {
  text: string;
  ra: RfCite[];
  rf: RfCite[];
  aspect?: RfAspect;
}

export interface RfSide {
  address: string;
  act: string;
  act_title: string;
  number: string;
  title: string;
  as_of: string | null;
  source_url: string;
  /** The model's mapping, for the editor: full or partial correspondence. */
  match: "full" | "partial";
}

export type CompareRfResult =
  | { status: "none" }
  | { status: "failed" }
  | {
      status: "ok";
      ra: { address: string; act_id: number; title: string; act_title: string };
      rf: RfSide[];
      same: RfRow[];
      differences: RfRow[];
      practical: RfRow[];
      /** A reviewer model confirmed each citation supports its row (null: no reviewer answered). */
      claims_checked: boolean;
      dropped: number;
    };

const RF_ADDRESS = /^rf:(\d+):art([\w.-]+)(?::p([\w.-]+))?(?::pt([\w.-]+))?$/;

function rfText(
  articles: Record<string, RfArticle>,
  address: string,
): string | null {
  const m = RF_ADDRESS.exec(address);
  if (!m) return null;
  const entry = articles[`rf:${m[1]}:art${m[2]}`];
  if (!entry) return null;
  const fake = { structure: [entry.article] } as unknown as Act;
  return normText(fake, m[2], m[3], m[4]);
}

function rfForModel(address: string, a: StructureNode): string {
  const lines: string[] = [];
  for (const p of a.parts ?? []) {
    lines.push(`[${address}:p${p.number}] ${p.text}`);
    for (const pt of p.points ?? []) {
      const sub = (pt.subpoints ?? [])
        .map((s) => ` ${s.number}) ${s.text}`)
        .join("");
      lines.push(
        `[${address}:p${p.number}:pt${pt.number}] ${pt.number}) ${pt.text}${sub}`,
      );
    }
  }
  return lines.join("\n");
}

const cache = new Map<string, { at: number; value: CompareRfResult }>();
const TTL = 60 * 60 * 1000;

/** The concordance entry of an Armenian article (by its act and article number), if any. */
export async function concordanceFor(act: Act, article: string) {
  const map = await getRfConcordance();
  const entry = map[`${act.base_id ?? act.arlis_id}:art${article}`];
  return entry && entry.rf_addresses.length ? entry : null;
}

export async function compareRf(
  address: string,
  lang: Lang,
  signal?: AbortSignal,
): Promise<CompareRfResult> {
  const key = `${address}|${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const a = parseAddress(address);
  const act = a?.article ? await loadAct(a.arlisId) : null;
  const art =
    act && a?.article ? findArticle(act.structure, a.article) : undefined;
  if (!act || !art || act.lang !== "hy") return { status: "none" };
  const entry = await concordanceFor(act, art.number);
  if (!entry) return { status: "none" };
  const rfArticles = await getRfArticles();
  const rf = entry.rf_addresses
    .map((x) => ({ address: x, e: rfArticles[x] }))
    .filter((x) => x.e);
  if (!rf.length) return { status: "none" };

  const raBase = `${act.arlis_id}:art${art.number}`;
  const user = [
    `ARMENIAN: ${act.title}, article ${art.number} «${art.title}»`,
    articleForModel(act, art),
    ...rf.map(
      (x) =>
        `\nRUSSIAN: ${x.e.act.short_title}, статья ${x.e.article.number} «${x.e.article.title}» (редакция от ${x.e.act.edition_as_of})\n${rfForModel(x.address, x.e.article)}`,
    ),
    `\nWrite every "text" field in ${LANG_NAME[lang]}.`,
  ].join("\n");

  let parsed: CompareRfModel | null = null;
  for (const t of readyTargets()) {
    try {
      for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
        const res = await llm(t).json({
          system: COMPARE_RF_SYSTEM,
          user:
            attempt === 0
              ? user
              : `${user}\nYour previous reply was not in ${LANG_NAME[lang]}: write the text fields in ${LANG_NAME[lang]} only.`,
          schema: CompareRfSchema,
          effort: "medium",
          maxTokens: 12000,
          signal,
        });
        if (!res) break;
        const texts = [...res.same, ...res.differences, ...res.practical].map(
          (r) => r.text,
        );
        if (texts.length && texts.every((x) => isInLang(x, lang))) parsed = res;
        else
          console.error(
            `[compare-rf] ${t.label}: ${texts.length ? "rows not in " + lang : "no rows"} (attempt ${attempt + 1})`,
          );
      }
      if (parsed) break;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[compare-rf] ${t.label}: failed:`, errorSummary(err));
    }
  }
  if (!parsed) return { status: "failed" };

  const today = new Date().toISOString().slice(0, 10);
  const raLive = inForce(act, today);
  let dropped = 0;
  const misses: string[] = [];
  const check = (cite: RfCite, side: "ra" | "rf"): RfCite | null => {
    // the material marks units as "[233594:art113:p1]": the model may copy the brackets
    const c = { ...cite, address: cite.address.trim().replace(/^\[|\]$/g, "").trim() };
    const text =
      side === "rf"
        ? rf.some(
            (x) =>
              c.address === x.address || c.address.startsWith(`${x.address}:`),
          )
          ? rfText(rfArticles, c.address)
          : null
        : raLive && (c.address === raBase || c.address.startsWith(`${raBase}:`))
          ? (() => {
              const p = parseAddress(c.address);
              return p?.article
                ? normText(act, p.article, p.part, p.point)
                : null;
            })()
          : null;
    if (!text) {
      misses.push(`${c.address}: no text`);
      return null;
    }
    if (quoteMatches(c.quote, text)) return c;
    const fixed = repairQuote(c.quote, text);
    if (!fixed) misses.push(`${c.address}: quote «${c.quote.slice(0, 80)}»`);
    return fixed ? { ...c, quote: fixed } : null;
  };
  const clean = (rows: CompareRfModel["same"], needRf: boolean): RfRow[] =>
    rows.flatMap((r) => {
      const ra = r.ra
        .map((c) => check(c, "ra"))
        .filter((c): c is RfCite => !!c);
      const rfc = r.rf
        .map((c) => check(c, "rf"))
        .filter((c): c is RfCite => !!c);
      if (!ra.length || (needRf && !rfc.length)) {
        dropped++;
        return [];
      }
      return [{ ...r, text: r.text.trim(), ra, rf: rfc }];
    });
  let same = clean(parsed.same, true);
  let differences = clean(parsed.differences, true) as RfRow[];
  let practical = clean(parsed.practical, false);

  // A2: does each cited norm support what its row says about that country?
  const rows = [...same, ...differences, ...practical];
  const claims = rows.flatMap((r, i) =>
    [...r.ra, ...r.rf].map((c) => ({
      text: i,
      raw: r.text,
      sentence: r.text,
      address: c.address,
    })),
  );
  const judged = await judgeClaims(
    claims,
    loadAct,
    signal,
    async (addr) => (addr.startsWith("rf:") ? rfText(rfArticles, addr) : null),
    COMPARE_CLAIM_SYSTEM,
  );
  if (judged) {
    const bad = new Set(
      judged
        .filter((j) => j.verdict === "no")
        .map((j) => `${j.sentence}\u0000${j.address}`),
    );
    const keep = (r: RfRow, needRf: boolean): RfRow | null => {
      const ra = r.ra.filter((c) => !bad.has(`${r.text}\u0000${c.address}`));
      const rfc = r.rf.filter((c) => !bad.has(`${r.text}\u0000${c.address}`));
      if (!ra.length || (needRf && !rfc.length)) {
        dropped++;
        return null;
      }
      return { ...r, ra, rf: rfc };
    };
    same = same.map((r) => keep(r, true)).filter((r): r is RfRow => !!r);
    differences = differences
      .map((r) => keep(r, true))
      .filter((r): r is RfRow => !!r);
    practical = practical
      .map((r) => keep(r, false))
      .filter((r): r is RfRow => !!r);
  }
  if (!same.length && !differences.length && !practical.length) {
    console.error(
      `[compare-rf] ${raBase}: every row dropped (${dropped}; model rows ${parsed.same.length}/${parsed.differences.length}/${parsed.practical.length}, judged ${judged ? "yes" : "no"}); first misses: ${misses.slice(0, 6).join(" | ")}`,
    );
    return { status: "failed" };
  }

  const value: CompareRfResult = {
    status: "ok",
    ra: {
      address: raBase,
      act_id: act.arlis_id,
      title: art.title,
      act_title: act.title,
    },
    rf: rf.map((x) => ({
      address: x.address,
      act: x.e.act.short_title,
      act_title: x.e.act.title,
      number: x.e.article.number,
      title: x.e.article.title,
      as_of: x.e.act.edition_as_of,
      source_url: x.e.act.source_url,
      match: entry.matches.find((m) => m.rf === x.address)?.match ?? "partial",
    })),
    same,
    differences,
    practical,
    claims_checked: !!judged,
    dropped,
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
