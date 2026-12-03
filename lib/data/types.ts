// Data shapes from CLAUDE.md ("Формат данных акта").

export type Lang = "hy" | "ru" | "en";

export type ActType = string; // "code", "law", "decision", ... (fixed in step 01)
export type ActStatus = string; // "active", "lost_force", ...

export interface Point {
  number: string;
  text: string;
}

export interface Part {
  number: string;
  text: string;
  points?: Point[];
}

export interface StructureNode {
  kind: "section" | "chapter" | "article";
  number: string;
  title: string;
  children?: StructureNode[];
  parts?: Part[];
}

export interface Edition {
  date: string;
  changing_act_id: number;
  consolidated_available: boolean;
}

export interface ActRelations {
  amended_by: number[];
  amends: number[];
  precedents: number[];
  clarifications: number[];
  unconstitutional: number[];
}

export interface Act {
  arlis_id: number;
  lang: Lang;
  original_id: number;
  translations: Partial<Record<Lang, number | null>>;
  translation_official: boolean;
  number: string;
  type: ActType;
  title: string;
  status: ActStatus;
  dates: {
    adopted: string | null;
    signed: string | null;
    in_force: string | null;
    lost_force: string | null;
  };
  source_url: string;
  fetched_at: string;
  structure: StructureNode[];
  editions: Edition[];
  relations: ActRelations;
}

/** Lightweight entry of public/data/acts/index.json. */
export type ActSummary = Pick<
  Act,
  "arlis_id" | "lang" | "number" | "type" | "title" | "status" | "dates"
>;

export interface ActListFilters {
  lang?: Lang;
  type?: ActType;
  status?: ActStatus;
  /** Case-insensitive substring of title or number. */
  query?: string;
  offset?: number;
  limit?: number;
}

export interface ActListResult {
  total: number;
  items: ActSummary[];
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

/**
 * Everything the UI may ask of the data store. The prototype implements it over
 * JSON files; step 13 swaps in a database implementation behind the same shape.
 */
export interface DataSource {
  getActList(filters?: ActListFilters): Promise<ActListResult>;
  getAct(arlisId: number): Promise<Act | null>;
  getArticle(address: string): Promise<ArticleResult | null>;
  getEditions(arlisId: number): Promise<Edition[]>;
  getPractice(address: string): Promise<PracticeItem[]>;
  getFaq(id: string): Promise<FaqEntry | null>;
}
