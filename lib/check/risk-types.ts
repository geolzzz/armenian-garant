// Contract risk analysis (step 17). Shared by the server (lib/check/risks.ts), the API routes and
// the client page, so it holds plain data only.

export type RiskSeverity = "critical" | "major" | "minor";

/**
 * missing_essential: an essential term is missing (the contract may be held not concluded);
 * imperative: a clause contradicts a mandatory norm (the clause is void); form: notarial form or
 * state registration not followed; unfavorable: a clause is against the user's side;
 * missing_protective: a protective term is missing; unclear: wording that can be read against
 * the user.
 */
export type RiskKind =
  | "missing_essential"
  | "imperative"
  | "form"
  | "unfavorable"
  | "missing_protective"
  | "unclear";

export const KIND_SEVERITY: Record<RiskKind, RiskSeverity> = {
  missing_essential: "critical",
  imperative: "critical",
  form: "critical",
  unfavorable: "major",
  missing_protective: "minor",
  unclear: "minor",
};

export const SEVERITY_ORDER: RiskSeverity[] = ["critical", "major", "minor"];

/** Kinds that need a confirmed norm; the others may stand as a practice recommendation. */
export const LAW_KINDS: RiskKind[] = [
  "missing_essential",
  "imperative",
  "form",
];

export interface RiskFinding {
  id: number;
  kind: RiskKind;
  severity: RiskSeverity;
  /** Paragraph of the clause and offsets of the quoted words in it; null: the contract as a whole. */
  para: number | null;
  start?: number;
  end?: number;
  /** The clause as written in the contract. */
  clause: string | null;
  /** RA norm with a verbatim quote (checked), unless a practice recommendation. */
  address: string | null;
  normQuote: string | null;
  normLabel?: string;
  normHref?: string;
  /** Not a requirement of law: a recommendation of practice. */
  practice: boolean;
  /** The norm's text in the edition in force on the contract date differs from today's. */
  editionDiffers?: boolean;
  explanation: string;
  /** Proposed wording, in the language of the contract. */
  fix: string | null;
  /** The checklist item the finding comes from. */
  checklistItem?: string;
}

export interface RiskRole {
  id: string;
  title: Record<"hy" | "ru" | "en", string>;
}

export interface ContractTypeInfo {
  type: string;
  title: Record<"hy" | "ru" | "en", string>;
  roles: RiskRole[];
  /** A lawyer approved the checklist; an unapproved one is not used. */
  approved: boolean;
}

export interface RiskDetect {
  paragraphs: string[];
  source: "text" | "docx" | "pdf" | "ocr" | "image";
  /** The model's guess, null when it could not tell. */
  type: string | null;
  docDate: string | null;
  types: ContractTypeInfo[];
}

export interface RiskReport {
  paragraphs: string[];
  langs: ("hy" | "ru" | "en")[];
  type: string;
  role: string;
  /** Contract date: the norms are those in force on it. */
  date: string;
  today: string;
  findings: RiskFinding[];
  counts: Record<RiskSeverity, number>;
  /** Two or three sentences on the contract as a whole, in the interface language. */
  summary: string;
  /** The contract names a governing law other than Armenian. */
  foreignLaw: boolean;
  /** Findings dropped because their norm or clause could not be confirmed. */
  dropped: number;
  /** A reviewer model judged each statement against its norm (null: none answered). */
  claimsChecked: boolean;
  ms: number;
  chars: number;
}
