import type { RefStatus } from "@/lib/check/types";

/** Colours of a status in the document and the lists; the text label always goes with them. */
export const STATUS_MARK: Record<RefStatus, string> = {
  lost: "bg-danger-soft text-danger decoration-danger",
  changed: "bg-changed-soft text-changed decoration-changed",
  pending: "bg-warn-soft text-warn decoration-warn",
  not_found: "bg-surface-2 text-fg decoration-border-strong decoration-dashed",
  unknown: "text-muted decoration-border-strong decoration-dotted",
  ok: "bg-ok-soft text-ok decoration-ok",
};

export const STATUS_DOT: Record<RefStatus, string> = {
  lost: "bg-danger",
  changed: "bg-changed",
  pending: "bg-warn",
  not_found: "border border-fg bg-transparent",
  unknown: "border border-dashed border-muted bg-transparent",
  ok: "bg-ok",
};
