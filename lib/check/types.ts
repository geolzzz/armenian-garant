// Report of the document check (step 13). Shared by the server (lib/check/check.ts), the API
// routes and the client page, so it holds plain data only.

/**
 * lost: the act or the norm lost force; not_found: no such article, part or point (a typo?);
 * changed: amended after the document date; pending: an amendment is adopted but not yet in
 * force; ok: in force and not changed since the document date; unknown: the act is not in our
 * working set or could not be identified, so the norm cannot be checked.
 */
export type RefStatus =
  | "lost"
  | "not_found"
  | "changed"
  | "pending"
  | "ok"
  | "unknown";

export const STATUS_ORDER: RefStatus[] = [
  "lost",
  "not_found",
  "changed",
  "pending",
  "unknown",
  "ok",
];

export type RefReason =
  | "act_lost"
  | "repealed"
  | "article_missing"
  | "part_missing"
  | "point_missing"
  | "changed"
  | "changed_other_part"
  | "pending"
  | "ok"
  | "ok_no_date"
  | "act_not_in_base"
  | "act_unknown";

export interface RefLink {
  label: string;
  href: string;
}

export interface CheckRef {
  id: number;
  /** Paragraph index and offsets of the reference inside it. */
  para: number;
  start: number;
  end: number;
  /** The reference as written in the document. */
  text: string;
  status: RefStatus;
  reason: RefReason;
  level: "norm" | "act";
  /** The act as our base knows it. */
  act?: { id?: number; base: number; title: string; number?: string; href: string };
  /** Norm address in the current edition ({arlis_id}:art{N}:p{N}:pt{N}). */
  address?: string;
  /** Article, part, point as resolved. */
  norm?: { article?: string; part?: string; point?: string };
  href?: string;
  /** Text of the cited unit in the current edition (shortened). */
  normText?: string;
  /** Text of the unit in the edition in force on the document date, when it differs. */
  oldText?: string;
  /** Lost force: when and by which act. */
  lost?: { date?: string; act?: string; actHref?: string };
  /** Amendments of the article after the document date. */
  changes?: { date: string; act: string; kind: string; actHref?: string }[];
  /** Adopted amendments in force later. */
  future?: { date: string; act: string | null }[];
  /** Two editions side by side (step 08), when the act has an edition history. */
  compareHref?: string;
  /** Changes of the article after the document date explained in plain words (step 18). */
  explained?: { id: string; date: string; editionId: number; summary: Record<"hy" | "ru" | "en", string> }[];
  /** Nearest existing norms for a reference that does not exist. */
  suggestions?: RefLink[];
}

export interface CheckReport {
  paragraphs: string[];
  /** Language of each paragraph. */
  langs: ("hy" | "ru" | "en")[];
  docDate: string | null;
  /** The date was found in the text (false: given by the user or missing). */
  docDateFromText: boolean;
  today: string;
  refs: CheckRef[];
  counts: Record<RefStatus, number>;
  ms: number;
  chars: number;
  /** How the text was obtained. */
  source: "text" | "docx" | "pdf" | "ocr" | "image";
}
