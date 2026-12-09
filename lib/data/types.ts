// Data shapes from CLAUDE.md ("Формат данных акта").

import type { CompareRfResult } from "../ai/compare-rf";

export type Lang = "hy" | "ru" | "en";

export type ActType = string; // "code", "law", "decision", ... (fixed in step 01)
export type ActStatus = string; // "active", "lost_force", ...

export interface Subpoint {
  number: string; // "ա", "բ", ...
  text: string;
}

export interface Point {
  number: string;
  text: string;
  subpoints?: Subpoint[];
}

export interface Part {
  number: string;
  text: string;
  points?: Point[];
  /** false when the source has no number (an article of one paragraph); number is then "1". */
  numbered?: boolean;
}

export interface StructureNode {
  kind: "section" | "chapter" | "article";
  number: string;
  title: string;
  children?: StructureNode[];
  parts?: Part[];
  /** Amendment notes such as "(4-րդ հոդվածը փոփ. 16.12.16 ՀՕ-10-Ն)". */
  notes?: string[];
  /** Text between a section/chapter heading and its first article. */
  intro?: string[];
  status?: "repealed";
}

export interface Edition {
  date: string | null;
  changing_act_id: number | null;
  changing_act: string | null;
  consolidated_id: number | null;
  consolidated_available: boolean;
  current?: boolean;
}

export interface ActRelations {
  amended_by: number[];
  amends: number[];
  related: number[];
  precedents: number[];
  clarifications: number[];
  unconstitutional: number[];
}

export interface Act {
  arlis_id: number;
  lang: Lang;
  original_id: number;
  translations: Partial<Record<Lang, number | null>>;
  /** null = not known from the source. */
  translation_official: boolean | null;
  /** Set on a translation made for an older Armenian edition than the current one. */
  translation_outdated?: boolean;
  translation_of?: number;
  number: string;
  type: ActType;
  type_raw?: string | null;
  title: string;
  status: ActStatus;
  status_raw?: string | null;
  dates: {
    adopted: string | null;
    signed: string | null;
    ratified?: string | null;
    in_force: string | null;
    lost_force: string | null;
  };
  /** Period this consolidated edition is valid for (arlis.am only); to = null means "until now". */
  edition_valid?: { from: string | null; to: string | null };
  /** "original" act text or "consolidated" edition with amendments incorporated. */
  doc_kind: "original" | "consolidated";
  official_publication: boolean;
  /** The original act all editions belong to. */
  base_id: number | null;
  organs?: Record<string, string | null>;
  publication?: string | null;
  special_note?: string | null;
  source_url: string;
  pdf_url?: string | null;
  files?: { url: string; title: string | null }[];
  data_source: string;
  fetched_at: string;
  preamble: string[];
  structure: StructureNode[];
  /** Body of an act without articles (most government decisions). */
  parts: Part[];
  annexes: { title: string; text: string }[];
  editions: Edition[];
  relations: ActRelations;
  /** Set on an AI translation (scripts/translate_acts.py): never official. */
  ai_translation?: AiTranslationInfo;
  /** Set on an earlier edition rebuilt from the editions store (step 08). */
  historic?: HistoricInfo;
}

export interface HistoricInfo {
  /** The current edition of the same act. */
  current_id: number;
  /** Date of the changing act that produced this edition. */
  date: string | null;
  changing_act: string | null;
}

/** One edition in the editions store (scripts/arlis/fetch_editions.py). */
export interface StoredEdition {
  id: number;
  date: string | null;
  changing_act: string | null;
  changing_act_id: number | null;
  current: boolean;
  /** false: the text of this edition is not in the store (only on ARLIS). */
  available: boolean;
  valid?: { from: string | null; to: string | null } | null;
  source_url?: string;
  fetched_at?: string;
  data_source?: string;
}

/** The editions of one act, newest first (the current one on top). */
export interface EditionHistory {
  act_id: number;
  editions: StoredEdition[];
}

export interface AiTranslationInfo {
  model: string;
  translated_at: string;
  /** fetched_at of the Armenian text that was translated. */
  source_fetched_at: string | null;
  glossary_terms: number;
  units: number;
  /** Articles (unit keys) that could not be translated and stay in Armenian. */
  untranslated: string[];
}

/** Entry of public/data/index.json. */
export type ActSummary = Pick<
  Act,
  | "arlis_id"
  | "lang"
  | "number"
  | "type"
  | "title"
  | "status"
  | "dates"
  | "base_id"
  | "original_id"
  | "translations"
  | "edition_valid"
  | "data_source"
  | "fetched_at"
> & {
  translation_outdated: boolean;
  articles: number;
  /** Body that adopted the act, as written in the source (organs.enacted_by). */
  organ?: string | null;
  /** Newest amendment listed for the act. */
  last_change?: { date: string; changing_act: string | null; changing_act_id: number | null } | null;
};

/** A list row: the Armenian act plus titles of its translations in the working set. */
export type ActListItem = ActSummary & {
  titles: Partial<Record<Lang, string>> & { ai?: Lang[] };
};

/** Titles of acts in three languages by Armenian act id; `alias` maps translation ids to it. */
export interface TitleIndex {
  titles: Record<
    string,
    Partial<Record<Lang, string>> & { ai?: Lang[]; edited?: Lang[] }
  >;
  alias: Record<string, number>;
}

export type ActSort = "adopted_desc" | "adopted_asc" | "changed_desc" | "title";

export interface ActListFilters {
  lang?: Lang;
  type?: ActType;
  status?: ActStatus;
  organ?: string;
  /** Adoption year range, inclusive. */
  yearFrom?: number;
  yearTo?: number;
  /** Case-insensitive substring of title or number (any language of the act). */
  query?: string;
  sort?: ActSort;
  offset?: number;
  limit?: number;
}

export interface ActListResult {
  total: number;
  items: ActListItem[];
}

/** Values present in the working set, for filter controls. */
export interface ActFacets {
  types: string[];
  statuses: string[];
  organs: string[];
  years: { min: number; max: number } | null;
}

/** A norm address split into parts: `{arlis_id}:art{N}:p{N}:pt{N}`. */
export interface NormAddress {
  arlisId: number;
  article?: string;
  part?: string;
  point?: string;
}

export interface ArticleResult {
  address: NormAddress;
  act: ActSummary;
  article: StructureNode;
  part?: Part;
  point?: Point;
}

// ---- Court practice (step 09, scripts/practice) ----------------------------------------

export type Court = "cassation" | "constitutional";
/** Chamber of the Court of Cassation; civil_admin until 2022, then civil and administrative (A3). */
export type Chamber = "civil_admin" | "civil" | "criminal" | "administrative" | "anticorruption";
export type Outcome = "satisfied" | "partly" | "rejected" | "returned" | "other";

/** A decision in the practice index (public/data/practice/index.json). No names of parties. */
export interface DecisionListItem {
  id: string;
  court: Court;
  chamber: Chamber | null;
  case_number: string | null;
  date: string | null;
  /** Constitutional Court: the official title without the applicant. */
  title: string | null;
  topic_hy: string | null;
  topic_ru: string | null;
  /** English topic (B5); null for older builds. */
  topic_en?: string | null;
  /** The topic is machine-made: "ai" from the decision's text, "norm" from its first applied norm. */
  topic_auto?: "ai" | "norm" | null;
  /** The first norms on the court's card, «ՀՀ Քրեական օրենսգիրք, Հոդված 243.1. …». */
  subject: string | null;
  outcome: Outcome | null;
  /** Number of extracted legal positions. */
  positions: number;
  /** Norm addresses in the working set the decision cites. */
  addresses: string[];
  /** Working-set act ids the decision cites. */
  acts: number[];
  has_text: boolean;
  source_url: string;
}

/** A legal position of the court extracted by the model; the quote is verified verbatim. */
export interface LegalPosition {
  hy: string;
  ru: string;
  quote: string;
  norms: string[];
}

export interface DecisionPositions {
  positions: LegalPosition[];
  /** "ai_unreviewed": material of the editorial office, not reviewed by a lawyer. */
  status: string;
  model: string;
  generated_at: string;
}

/** A norm cited by a decision; address is set when the act is in the working set. */
export interface DecisionNorm {
  base: number;
  act_id: number | null;
  article: string;
  part: string | null;
  point: string | null;
  address: string | null;
  /** Stored edition in force on the decision date (acts with an edition history). */
  edition_id: number | null;
  /** Times the text cites it; 0 when only the court's card lists it. */
  count: number;
  /** Listed among the norms on the court's card. */
  tagged: boolean;
}

/** An act cited by decisions: the working-set act, or the latest ARLIS document otherwise. */
export interface PracticeAct {
  act_id: number | null;
  arlis_id: number | null;
  title: string | null;
  number: string | null;
}

export interface Decision {
  id: string;
  source: string;
  court: Court;
  chamber: Chamber | null;
  case_number: string | null;
  date: string | null;
  title: string | null;
  /** Norms the court listed on the decision card. */
  tagged: { act: string; articles: { number: string | null; title: string }[] }[];
  files: string[];
  text_file: string | null;
  paragraphs: string[];
  /** [paragraph, start, end, address]: references in the text that point into the working set. */
  links: [number, number, number, string][];
  norms: DecisionNorm[];
  source_url: string;
  fetched_at: string | null;
  data_source: string;
}

/** A decision citing a norm, with what the article panel and the AI need. */
export interface PracticeHit {
  decision: DecisionListItem;
  part: string | null;
  point: string | null;
  count: number;
  tagged: boolean;
  positions: LegalPosition[];
}

export interface NormPracticeEntry {
  id: string;
  part: string | null;
  point: string | null;
  count: number;
  tagged: boolean;
  edition_id: number | null;
}

/** A text in the three languages of the interface. */
export type Tri = Record<Lang, string>;

/** Status of an editorial answer (step 11). Only verified or approved answers are published. */
export type FaqStatus = "draft" | "auto_verified" | "lawyer_approved" | "needs_fix" | "rejected";

/** A frequent question (step 10); status is null while no published answer exists. */
export interface FaqQuestion {
  id: string;
  question: Tri;
  topic: string;
  score: number;
  signals_count: number;
  status: FaqStatus | null;
}

/** Node of the tree of situations: sphere, topic or subtopic; leaves are question ids. */
export interface FaqTreeNode {
  id: string;
  title: Tri;
  children?: FaqTreeNode[];
  questions?: string[];
}

export interface FaqTree {
  generated_at: string;
  spheres: FaqTreeNode[];
}

export interface FaqNorm {
  address: string;
  /** Verbatim quote of the Armenian text in force (checked by scripts/faq/verify.py). */
  quote: string;
  why: Partial<Tri>;
}

export interface FaqPractice {
  source: "cassation" | "constitutional";
  /** Decision id (cass-N). */
  id: string;
  position: string;
  address: string;
  date: string | null;
  case_number: string | null;
  quote: string | null;
  used: boolean;
}

/** Editorial answer prepared by AI from our base (CLAUDE.md rule 4: "материал редакции"). */
export interface FaqAnswer {
  id: string;
  tree_path: string[];
  related: string[];
  question: Tri;
  topic: string;
  short_answer: Tri;
  full_answer: Tri;
  steps: Tri[];
  norms: FaqNorm[];
  practice: FaqPractice[];
  caveats: Tri[];
  as_of: string;
  status: FaqStatus;
  generated_by: string;
  reviewed_by: string | null;
  /**
   * fix-review-01, A2: quotes are verbatim, and a reviewer model confirmed that the norm of every
   * footnote supports its sentence. Missing in answers made before these checks.
   */
  checks?: { quotes: boolean; footnotes: boolean; footnotes_partial?: number };
  /** Step 16, relocant topics: the cited article compared with Russian law, per language. */
  rf_compare?: {
    address: string;
    by_lang: Partial<Record<Lang, Extract<CompareRfResult, { status: "ok" }>>>;
    generated_at: string;
  };
}

/** An act referred to by a working-set act (relations, changing acts), from the ARLIS dump. */
export interface RelatedAct {
  id: number;
  number: string | null;
  type: string | null;
  titles: Partial<Record<Lang, string>>;
  adopted: string | null;
  status: string | null;
}

/** Lookups for recognising references to other acts inside texts. */
export interface RefIndex {
  /** Act number -> [base act id, adoption date]; numbers repeat across years. */
  numbers: Record<string, [number, string | null][]>;
  /** Normalised law title (see lib/xref/titles.ts) -> base act id. */
  lawTitles: Record<string, number>;
  /** Base act id -> Armenian title, number, status, date of loss of force (whole dump). */
  bases: Record<string, { t: string; n: string | null; s: string | null; l: string | null }>;
}

/**
 * Everything the UI may ask of the data store. The prototype implements it over
 * JSON files; step 13 swaps in a database implementation behind the same shape.
 */
export interface DataSource {
  getActList(filters?: ActListFilters): Promise<ActListResult>;
  getActFacets(lang?: Lang): Promise<ActFacets>;
  getAct(arlisId: number): Promise<Act | null>;
  getArticle(address: string): Promise<ArticleResult | null>;
  getEditions(arlisId: number): Promise<Edition[]>;
  /** Decisions citing a norm or anything inside it, those with legal positions first. */
  getPractice(address: string): Promise<PracticeHit[]>;
  getPracticeIndex(): Promise<DecisionListItem[]>;
  /** Article number -> decisions citing it, for a working-set act (current Armenian id). */
  getPracticeByAct(actId: number): Promise<Record<string, NormPracticeEntry[]>>;
  getDecision(id: string): Promise<Decision | null>;
  getDecisionPositions(id: string): Promise<DecisionPositions | null>;
  /** Legal positions of every decision that has them, by decision id. */
  getPracticePositions(): Promise<Record<string, DecisionPositions>>;
  getPracticeActs(): Promise<Record<string, PracticeAct>>;
  /** Frequent questions in score order, with the status of their published answer. */
  getFaqQuestions(): Promise<FaqQuestion[]>;
  getFaqTree(): Promise<FaqTree | null>;
  /** A published editorial answer, null if there is none. */
  getFaqAnswer(id: string): Promise<FaqAnswer | null>;
  /** Published answers citing an article ("{arlis_id}:art{N}"), as questions. */
  getFaqByArticle(article: string): Promise<FaqQuestion[]>;
  /** "{arlis_id}:art{N}" -> ids of published answers citing that article. */
  getFaqArticleIndex(): Promise<Record<string, string[]>>;
  getRelatedActs(ids: number[]): Promise<Record<number, RelatedAct>>;
  getRefIndex(): Promise<RefIndex>;
  /** AI translation of an Armenian act (public/data/translations), null if there is none. */
  getAiTranslation(originalId: number, lang: Lang): Promise<Act | null>;
  /** Languages that have an AI translation, by Armenian act id. */
  getAiTranslationIndex(): Promise<Record<number, Lang[]>>;
  /** Titles of the acts in three languages (public/data/titles.json). */
  getTitleIndex(): Promise<TitleIndex>;
  /** Short AI annotation of an Armenian act (public/data/briefs), null if there is none. */
  getActBrief(originalId: number): Promise<ActBrief | null>;
  /** Feed of coming and recent changes (public/data/changes.json, scripts/build_changes.py). */
  getChanges(): Promise<ChangesFeed>;
  /** The newest run of change detection (public/data/monitoring/changes.json, step 14). */
  getMonitoring(): Promise<MonitorRun>;
  /** Spheres of monitoring with their titles (lib/monitoring/topics.json). */
  getSpheres(): Promise<MonitorSphere[]>;
  /** RA -> RF map by "{base_id}:art{N}" (public/data/rf/concordance.json, step 16). */
  getRfConcordance(): Promise<Record<string, RfConcordance>>;
  /** Russian articles the map points to, by "rf:{nd}:art{N}" (public/data/rf/articles.json). */
  getRfArticles(): Promise<Record<string, RfArticle>>;
  /** Editions with texts in the store for an act (by its current id), null if none are stored. */
  getEditionHistory(actId: number): Promise<EditionHistory | null>;
  /** An earlier edition rebuilt as an act (historic set), null if it is not in the store. */
  getEdition(editionId: number): Promise<Act | null>;
  /** Changes of the codes explained (public/data/explained/index.json, step 18), newest first. */
  getExplainedIndex(): Promise<ExplainedRow[]>;
  /** One explained change with its texts, null if there is none or a lawyer rejected it. */
  getExplained(id: string): Promise<ExplainedChange | null>;
}

export type ChangeKind = "in_force" | "lost_force" | "amended";

export type { MonitorItem, MonitorRun } from "../monitoring/match";
import type { MonitorRun } from "../monitoring/match";

export interface MonitorSphere {
  id: string;
  title: Record<Lang, string>;
}

export interface ChangeItem {
  kind: ChangeKind;
  date: string;
  act_id: number;
  base_id: number | null;
  title: string;
  number: string | null;
  /** Set when the change concerns one article (from its notes). */
  article?: string;
  changing_act?: string | null;
  changing_act_id?: number | null;
}

export interface ChangesFeed {
  data_date: string | null;
  window_days: number;
  /** Coming changes nearest first, then recent editions newest first. */
  items: ChangeItem[];
}

/** "Briefly" tab: an editorial AI annotation of an act (scripts/brief_acts.py). */
export interface ActBrief {
  act_id: number;
  model: string;
  generated_at: string;
  /** fetched_at of the act text the brief was written from. */
  source_fetched_at: string;
  /** auto_verified: every article it names exists in the act; needs_fix otherwise. */
  status: "auto_verified" | "needs_fix";
  summary: Record<Lang, string>;
  key_articles: { article: string; why: Record<Lang, string> }[];
}

// --- Step 16: Russian law for comparison only ---------------------------------------------

/** A Russian federal act as the comparison cites it (ips.pravo.gov.ru). */
export interface RfActRef {
  rf_id: string;
  short_title: string;
  title: string;
  number: string;
  /** The date of the edition the text is in ("редакция от …"). */
  edition_as_of: string | null;
  source_url: string;
  fetched_at: string;
}

export interface RfArticle {
  act: RfActRef;
  article: StructureNode;
}

/** Armenian article -> Russian articles on the same matter (scripts/compare/build_concordance.py). */
export interface RfConcordance {
  ra_address: string;
  ra_base: string;
  ra_title: string;
  rf_addresses: string[];
  match: "full" | "partial" | "none";
  matches: {
    rf: string;
    match: "full" | "partial";
    confidence: number;
    note: string;
  }[];
  note: string;
  review: boolean;
  /** Set when a lawyer decided on the row (lib/compare/edits.ts). */
  reviewed?: { action: "confirm" | "reject"; by: string; at: string; comment: string };
}

/** A lawyer's decision on one row of the RA-RF map (lib/compare/concordance_edits.json). */
export interface RfConcordanceEdit {
  action: "confirm" | "reject";
  /** For "confirm": the Russian articles kept (a subset of the model's matches). */
  rf_addresses: string[];
  reviewer: string;
  comment: string;
  at: string;
}

// --- step 18: changes explained (scripts/changes/classify.py, public/data/explained) ---------

/** Who a change concerns (the profile ids of scripts/changes/classify.py). */
export const CHANGE_PROFILES = [
  "employers",
  "employees",
  "sole_proprietors",
  "companies",
  "accountants",
  "foreigners",
  "landlords",
  "tenants",
  "individuals",
  "consumers",
  "banks",
] as const;
export type ChangeProfile = (typeof CHANGE_PROFILES)[number];
export type ChangeImportance = "high" | "medium" | "low";
export type ChangeClass = "technical" | "substantive" | "new" | "repealed";
export interface ExplainedUnit {
  /** "art15:p2:pt3" in the act; the addresses below carry the edition ids. */
  key: string;
  change: "amended" | "new" | "repealed";
  class: ChangeClass;
  old: { address: string; text: string } | null;
  new: { address: string; text: string } | null;
}

/** A lawyer's decision on a card (lib/changes/reviews.json). */
export interface ChangeReview {
  action: "approve" | "reject";
  reviewer: string;
  comment: string;
  at: string;
}

/** One row of the feed: the changes of one article in one edition. */
export interface ExplainedRow {
  id: string;
  base_id: number;
  act_id: number;
  code: "labour" | "tax" | "civil" | null;
  act_title: string;
  edition_id: number;
  old_edition_id: number;
  /** The day the edition took effect. */
  date: string;
  changing_acts: { id: number | null; label: string | null; date: string | null }[];
  article: string;
  article_title: string;
  class: ChangeClass;
  status?: "auto_verified" | "partial" | "needs_fix";
  who: { profile: ChangeProfile; importance: ChangeImportance }[] | null;
  technical_line: Tri | null;
  /** First sentence of what changed. */
  summary: Tri | null;
  units: number;
  /** A card with an explanation is shown (technical rows have a line only). */
  explained: boolean;
  review?: ChangeReview | null;
}

export interface ExplainedChange extends Omit<ExplainedRow, "units" | "summary"> {
  units: ExplainedUnit[];
  what_changed?: Tri;
  by_profile?: Partial<Record<ChangeProfile, Tri>>;
  actions?: Tri[];
  transitional?: { address: string; quote: string; act: string | null }[];
  claims?: { verdict: "yes" | "partial" | "no" | null } | null;
  generated_at: string;
  /** The lawyer's queue: important for some profile. */
  queue?: boolean;
}
