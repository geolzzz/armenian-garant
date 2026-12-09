import "server-only";

// Step 17: a contract analysed by the law of the Republic of Armenia for one of its parties.
// The model reads the contract with the checklist of its type (approved by a lawyer) and the
// texts of the checklist's norms. Each finding is then checked: the quoted clause must be in the
// contract, the norm must be one of the material's and the quote word for word in it, and a
// reviewer model judges that the norm supports what is said (fix-review-01, A2). A finding that
// needs the law (missing essential term, mandatory norm, form) and has no confirmed norm is
// dropped; any other one stays only as a practice recommendation. Nothing is stored.
import { getActOrEdition, getEditionHistory } from "../data";
import { addressWithin, parseAddress } from "../data/address";
import type { Act } from "../data/types";
import {
  getChecklist,
  usable,
  type Checklist,
  type ChecklistItem,
} from "../data/checklists";
import { judgeClaims } from "../ai/claims";
import { readyTargets } from "../ai/client";
import { loadAct } from "../ai/context";
import { isInLang, LANG_NAME } from "../ai/lang";
import { errorSummary, isAbort, llm } from "../ai/llm";
import { normText } from "../ai/norms";
import {
  RISK_CLAIM_SYSTEM,
  RISK_DETECT_SYSTEM,
  RISK_SYSTEM,
  RISK_WALK_SYSTEM,
} from "../ai/prompts/risks";
import {
  RiskDetectSchema,
  RiskSchema,
  RiskWalkSchema,
  type RiskModel,
  type RiskWalk,
} from "../ai/schema";
import { quoteMatches, repairQuote } from "../ai/verify";
import { addressShort } from "../cite";
import { normAnchor } from "../search/citation";
import { paragraphLang } from "./refs";
import {
  KIND_SEVERITY,
  LAW_KINDS,
  SEVERITY_ORDER,
  type RiskFinding,
  type RiskReport,
} from "./risk-types";

type Lang = "hy" | "ru" | "en";

const CHUNK = 24_000;
const NORM_CHARS = 1_600;
const MAX_FINDINGS = 40;

// ------------------------------------------------------------------ detection

export async function detectType(
  paragraphs: string[],
  types: Checklist[],
  signal?: AbortSignal,
): Promise<string | null> {
  if (!types.length) return null;
  const head = paragraphs.join("\n").slice(0, 4000);
  const list = types
    .map((c) => `- ${c.type}: ${c.title.en} (${c.title.ru})`)
    .join("\n");
  for (const t of readyTargets("risks")) {
    try {
      const res = await llm(t).json({
        system: RISK_DETECT_SYSTEM,
        user: `Types:\n${list}\n\nContract (beginning):\n${head}`,
        schema: RiskDetectSchema,
        effort: "low",
        maxTokens: 2000,
        signal,
      });
      if (!res) continue;
      const type = types.find((c) => c.type === res.type);
      return type && res.confidence >= 0.4 ? type.type : null;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[risks] detect ${t.label}:`, errorSummary(err));
    }
  }
  return null;
}

// ------------------------------------------------------------------ helpers

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Offsets of a clause inside its paragraph, whitespace and letter case aside. */
export function locate(
  paragraph: string,
  clause: string,
): { start: number; end: number } | null {
  const words = clause
    .replace(/[«»“”"„]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return null;
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const n of [words.length, Math.min(words.length, 8)]) {
    const re = new RegExp(
      words.slice(0, n).map(esc).join('[\\s«»“”"„]+'),
      "iu",
    );
    const m = re.exec(paragraph);
    if (m) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/** Text of a norm in the edition in force on a date, when it is not today's edition. */
async function textOnDate(
  act: Act,
  address: string,
  date: string,
): Promise<string | null> {
  if (!act.edition_valid?.from || date >= act.edition_valid.from) return null;
  const history = await getEditionHistory(act.arlis_id).catch(() => null);
  const then = history?.editions.find(
    (e) => e.available && (e.valid?.from ?? e.date ?? "9999") <= date,
  );
  if (!then || then.current) return null;
  const old = await getActOrEdition(then.id).catch(() => null);
  const a = parseAddress(address);
  return old && a?.article ? normText(old, a.article, a.part, a.point) : null;
}

const FOREIGN_LAW = [
  /governed by (?:and construed in accordance with )?the laws? of (?!(?:the )?Republic of Armenia|Armenia)/i,
  /(?:применяется|применимым (?:правом|законодательством) является|регулируется|подчиняется)\s+(?:материальное\s+)?(?:право|правом|законодательств\w*)\s+(?!Республики Армения|РА\b)[А-ЯЁ]/u,
  /(?:Ռուսաստանի Դաշնության|Անգլիայի|ՌԴ)\s+(?:իրավունք|օրենսդրությ)/u,
];

// ------------------------------------------------------------------ analysis

export interface AnalyzeInput {
  paragraphs: string[];
  type: string;
  role: string;
  date: string;
  lang: Lang;
  signal?: AbortSignal;
}

export type AnalyzeError =
  "no_checklist" | "checklist_not_approved" | "bad_role" | "failed";

export async function analyzeContract(
  input: AnalyzeInput,
): Promise<RiskReport | { error: AnalyzeError }> {
  const started = Date.now();
  const checklist = await getChecklist(input.type);
  if (!checklist) return { error: "no_checklist" };
  if (!usable(checklist)) return { error: "checklist_not_approved" };
  if (!checklist.roles.some((r) => r.id === input.role))
    return { error: "bad_role" };
  const today = new Date().toISOString().slice(0, 10);
  const { paragraphs, lang, signal } = input;

  // the user's side: items for both sides and for this role
  const items = checklist.items.filter((i) => !i.side || i.side === input.role);
  const scopes: { item: ChecklistItem; text: string }[] = [];
  for (const it of items) {
    if (!it.address) continue;
    const a = parseAddress(it.address);
    const act = a?.article ? await loadAct(a.arlisId) : null;
    const text =
      act && a?.article ? normText(act, a.article, a.part, a.point) : null;
    if (text) scopes.push({ item: it, text });
  }
  const role = checklist.roles.find((r) => r.id === input.role)!;
  const material = [
    `Contract type: ${checklist.title.en}. The user's role: ${role.title.en} (${input.role}). Contract date: ${input.date}. Interface language: ${LANG_NAME[lang]}.`,
    "\nChecklist:",
    ...items.map(
      (i) =>
        `- ${i.id} [${i.kind}${i.side ? `, protects ${i.side}` : ""}${i.practice ? ", practice recommendation" : ""}] ${i.text.en}${i.address ? ` (${i.address})` : ""}`,
    ),
    "\nNorms:",
    ...scopes.map(
      (s) =>
        `[${s.item.address}] ${s.text.length > NORM_CHARS ? `${s.text.slice(0, NORM_CHARS)}…` : s.text}`,
    ),
  ].join("\n");

  // the second pass: mandatory, form and essential items one by one
  const rules = scopes.filter(
    (s) => s.item.kind === "imperative" || s.item.kind === "essential" || s.item.kind === "form",
  );
  const rulesMaterial = [
    `Interface language: ${LANG_NAME[lang]}. The user's role: ${role.title.en}. Contract date: ${input.date}.`,
    "\nRules:",
    ...rules.map(
      (s) =>
        `- ${s.item.id} [${s.item.kind}] ${s.item.text.en}\n  Norm [${s.item.address}]: ${s.text.length > NORM_CHARS ? `${s.text.slice(0, NORM_CHARS)}…` : s.text}`,
    ),
  ].join("\n");

  // the contract, in parts when long (each part read with the whole checklist)
  const chunks: number[][] = [];
  let cur: number[] = [];
  let size = 0;
  paragraphs.forEach((p, i) => {
    if (cur.length && size + p.length > CHUNK) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(i);
    size += p.length + 8;
  });
  if (cur.length) chunks.push(cur);
  const outline =
    chunks.length > 1
      ? `\nThe whole contract in outline (first words of each paragraph):\n${paragraphs.map((p, i) => `[¶${i}] ${p.slice(0, 160)}`).join("\n")}`
      : "";

  const raw: RiskModel["findings"] = [];
  let summary = "";
  let foreign = false;
  for (const [ci, chunk] of chunks.entries()) {
    const part =
      chunks.length > 1
        ? `\nThis is part ${ci + 1} of ${chunks.length} of the contract. Report missing terms (para null) only in part 1, judging by the outline.`
        : "";
    const contract = `\n\nContract:\n${chunk.map((i) => `[¶${i}] ${paragraphs[i]}`).join("\n")}`;
    const user = `${material}${outline}${part}${contract}`;
    const [res, walk] = await Promise.all([
      callModel(user, lang, signal),
      walkRules(rules, `${rulesMaterial}${outline}${part}${contract}`, signal),
    ]);
    if (!res) return { error: "failed" };
    const own = res.findings.filter((f) => ci === 0 || f.para !== null);
    const extra = walkFindings(walk, rules).filter((f) => ci === 0 || f.para !== null);
    // a clause the walk found against a mandatory norm is not also reported as merely unfavorable
    const article = (a: string | null) => a?.replace(/^\[|\]$/g, "").split(":").slice(0, 2).join(":");
    raw.push(
      ...own.filter(
        (f) =>
          !(
            (f.kind === "unfavorable" || f.kind === "unclear") &&
            extra.some((x) => x.para !== null && x.para === f.para && (!f.address || article(f.address) === article(x.address)))
          ),
      ),
      ...extra.filter(
        (x) =>
          !own.some(
            (f) =>
              LAW_KINDS.includes(f.kind) &&
              (f.checklist === x.checklist || article(f.address) === article(x.address)),
          ),
      ),
    );
    if (ci === 0) {
      summary = res.summary;
      foreign = res.foreign_law;
    }
  }

  // ---- checks
  let dropped = 0;
  const why = { clause: 0, norm: 0, claim: 0 };
  const kept: RiskFinding[] = [];
  const seen = new Set<string>();
  for (const f of raw.slice(0, MAX_FINDINGS * 2)) {
    let para =
      f.para !== null && f.para >= 0 && f.para < paragraphs.length
        ? f.para
        : null;
    let pos: { start: number; end: number } | null = null;
    if (f.clause && para !== null) pos = locate(paragraphs[para], f.clause);
    if (f.clause && !pos) {
      // the right words in another paragraph
      for (let i = 0; i < paragraphs.length && !pos; i++) {
        pos = locate(paragraphs[i], f.clause);
        if (pos) para = i;
      }
    }
    const needsClause =
      f.kind === "imperative" ||
      f.kind === "unfavorable" ||
      f.kind === "unclear";
    if (needsClause && !pos) {
      dropped++;
      why.clause++;
      continue;
    }
    const finding: RiskFinding = {
      id: kept.length + 1,
      kind: f.kind,
      severity: KIND_SEVERITY[f.kind],
      para: pos
        ? para
        : f.kind === "missing_essential" || f.kind === "missing_protective"
          ? null
          : para,
      ...(pos && para !== null ? { start: pos.start, end: pos.end } : {}),
      clause:
        pos && para !== null
          ? paragraphs[para].slice(pos.start, pos.end)
          : null,
      address: null,
      normQuote: null,
      practice: false,
      explanation: f.explanation.trim(),
      fix: f.fix?.trim() || null,
      ...(f.checklist && items.some((i) => i.id === f.checklist)
        ? { checklistItem: f.checklist }
        : {}),
    };
    // the material marks units as "[233594:art662:p1]": the model may copy the brackets
    const address = f.address?.trim().replace(/^\[|\]$/g, "").trim();
    const cited =
      address && f.quote
        ? await confirmNorm(address, f.quote, scopes, input.date)
        : null;
    if (cited) {
      finding.address = cited.address;
      finding.normQuote = cited.quote;
      finding.editionDiffers = cited.editionDiffers;
    } else if (LAW_KINDS.includes(f.kind)) {
      dropped++;
      why.norm++;
      continue;
    } else finding.practice = true;
    const key = `${finding.kind}|${finding.para}|${finding.address ?? finding.checklistItem ?? finding.explanation.slice(0, 40)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(finding);
  }

  // ---- A2: the norm supports what is said about the clause
  const withNorm = kept.filter((f) => f.address);
  const judged = await judgeClaims(
    withNorm.map((f, i) => ({
      text: i,
      raw: f.explanation,
      sentence: f.clause
        ? `${f.explanation} (Clause: «${f.clause}»)`
        : f.explanation,
      address: f.address!,
    })),
    loadAct,
    signal,
    undefined,
    RISK_CLAIM_SYSTEM,
  ).catch((err) => {
    if (isAbort(err, signal)) throw err;
    return null;
  });
  const rejected = new Set<RiskFinding>();
  for (const j of judged ?? []) {
    if (j.verdict !== "no") continue;
    const f = withNorm[j.text];
    if (LAW_KINDS.includes(f.kind)) rejected.add(f);
    else Object.assign(f, { address: null, normQuote: null, practice: true });
  }
  dropped += rejected.size;
  why.claim = rejected.size;
  if (dropped) console.error(`[risks] dropped: clause ${why.clause}, norm ${why.norm}, claim ${why.claim}`);
  const findings = kept
    .filter((f) => !rejected.has(f))
    .sort(
      (a, b) =>
        SEVERITY_ORDER.indexOf(a.severity) -
          SEVERITY_ORDER.indexOf(b.severity) ||
        Number(a.practice) - Number(b.practice) ||
        (a.para ?? -1) - (b.para ?? -1),
    )
    .slice(0, MAX_FINDINGS)
    .map((f, i) => {
      const a = f.address ? parseAddress(f.address) : null;
      return {
        ...f,
        id: i + 1,
        ...(a?.article
          ? {
              normLabel: addressShort(f.address!, lang),
              normHref: `/acts/${a.arlisId}#${normAnchor(a.article, a.part, a.point)}`,
            }
          : {}),
      };
    });

  const counts = { critical: 0, major: 0, minor: 0 };
  for (const f of findings) counts[f.severity]++;
  const text = paragraphs.join("\n");
  return {
    paragraphs,
    langs: paragraphs.map((p) => paragraphLang(p)),
    type: input.type,
    role: input.role,
    date: input.date,
    today,
    findings,
    counts,
    summary: summary.trim(),
    foreignLaw: foreign || FOREIGN_LAW.some((re) => re.test(text)),
    dropped,
    claimsChecked: judged !== null,
    ms: Date.now() - started,
    chars: text.length,
  };
}

async function walkRules(
  rules: { item: ChecklistItem; text: string }[],
  user: string,
  signal?: AbortSignal,
): Promise<RiskWalk | null> {
  if (!rules.length) return null;
  for (const t of readyTargets("risks")) {
    try {
      const res = await llm(t).json({
        system: RISK_WALK_SYSTEM,
        user,
        schema: RiskWalkSchema,
        effort: "medium",
        maxTokens: 12000,
        signal,
      });
      if (res) return res;
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[risks] walk ${t.label}:`, errorSummary(err));
    }
  }
  return null;
}

/** The walk's verdicts as findings of the main kind; they go through the same checks. */
function walkFindings(
  walk: RiskWalk | null,
  rules: { item: ChecklistItem; text: string }[],
): RiskModel["findings"] {
  const out: RiskModel["findings"] = [];
  for (const v of walk?.items ?? []) {
    const rule = rules.find((r) => r.item.id === v.id);
    if (!rule || v.verdict === "ok" || !v.quote || !v.explanation.trim()) continue;
    const kind =
      v.verdict === "violated" && rule.item.kind === "imperative"
        ? "imperative"
        : v.verdict === "violated" && rule.item.kind === "form"
          ? "form"
          : v.verdict === "not_agreed" && rule.item.kind === "essential"
            ? "missing_essential"
            : null;
    if (!kind) continue;
    out.push({
      kind,
      para: v.para,
      clause: v.clause,
      checklist: rule.item.id,
      address: rule.item.address!,
      quote: v.quote,
      practice: false,
      explanation: v.explanation,
      fix: v.fix,
    });
  }
  return out;
}

async function callModel(
  user: string,
  lang: Lang,
  signal?: AbortSignal,
): Promise<RiskModel | null> {
  for (const t of readyTargets("risks")) {
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await llm(t).json({
          system: RISK_SYSTEM,
          user:
            attempt === 0
              ? user
              : `${user}\nYour previous reply was not in ${LANG_NAME[lang]}: write "explanation" and "summary" in ${LANG_NAME[lang]} only.`,
          schema: RiskSchema,
          effort: "medium",
          maxTokens: 16000,
          signal,
        });
        if (!res) break;
        const texts = [
          res.summary,
          ...res.findings.map((f) => f.explanation),
        ].filter(Boolean);
        if (texts.every((x) => isInLang(x, lang)) || attempt === 1) return res;
      }
    } catch (err) {
      if (isAbort(err, signal)) throw err;
      console.error(`[risks] ${t.label}:`, errorSummary(err));
    }
  }
  return null;
}

/** The norm, if it is one of the material's and the quote is word for word in it. */
async function confirmNorm(
  address: string,
  quote: string,
  scopes: { item: ChecklistItem; text: string }[],
  date: string,
): Promise<{ address: string; quote: string; editionDiffers: boolean } | null> {
  const inMaterial = scopes.some(
    (s) =>
      addressWithin(address, s.item.address!) ||
      addressWithin(s.item.address!, address),
  );
  if (!inMaterial) return null;
  const a = parseAddress(address);
  const act = a?.article ? await loadAct(a.arlisId) : null;
  if (
    !act ||
    !a?.article ||
    act.lang !== "hy" ||
    act.status !== "active" ||
    act.edition_valid?.to
  )
    return null;
  const text = normText(act, a.article, a.part, a.point);
  if (!text) return null;
  const q = quoteMatches(quote, text) ? quote : repairQuote(quote, text);
  if (!q) return null;
  const old = await textOnDate(act, address, date);
  return {
    address,
    quote: q,
    editionDiffers: old !== null && norm(old) !== norm(text),
  };
}
