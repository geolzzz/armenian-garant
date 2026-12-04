// Data shapes from CLAUDE.md ("Формат данных акта").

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
export type ActListItem = ActSummary & { titles: Partial<Record<Lang, string>> };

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

export interface PracticeItem {
  id: string;
  court: string;
  case_number: string;
  date: string;
  title: string;
  summary?: string;
  /** Norm addresses this decision applies. */
  addresses: string[];
  source_url: string;
  fetched_at: string;
}

export interface FaqEntry {
  id: string;
  lang: Lang;
  question: string;
  answer: string;
  /** Norm addresses cited in the answer. */
  addresses: string[];
  /** Editorial material: shown with its review status (CLAUDE.md rule 4). */
  review_status: "draft" | "ai_checked" | "lawyer_approved";
  updated_at: string;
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
  getPractice(address: string): Promise<PracticeItem[]>;
  getFaq(id: string): Promise<FaqEntry | null>;
  getRelatedActs(ids: number[]): Promise<Record<number, RelatedAct>>;
  getRefIndex(): Promise<RefIndex>;
  /** AI translation of an Armenian act (public/data/translations), null if there is none. */
  getAiTranslation(originalId: number, lang: Lang): Promise<Act | null>;
  /** Languages that have an AI translation, by Armenian act id. */
  getAiTranslationIndex(): Promise<Record<number, Lang[]>>;
  /** Short AI annotation of an Armenian act (public/data/briefs), null if there is none. */
  getActBrief(originalId: number): Promise<ActBrief | null>;
  /** Feed of coming and recent changes (public/data/changes.json, scripts/build_changes.py). */
  getChanges(): Promise<ChangesFeed>;
  /** Editions with texts in the store for an act (by its current id), null if none are stored. */
  getEditionHistory(actId: number): Promise<EditionHistory | null>;
  /** An earlier edition rebuilt as an act (historic set), null if it is not in the store. */
  getEdition(editionId: number): Promise<Act | null>;
}

export type ChangeKind = "in_force" | "lost_force" | "amended";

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
