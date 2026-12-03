// Domain badges. They use useTranslations, so they render in server and client components.
import { useTranslations } from "next-intl";
import Badge, { type BadgeTone } from "./ui/Badge";

const STATUS_TONE: Record<string, BadgeTone> = {
  active: "ok",
  partially_active: "warn",
  lost_force: "danger",
  suspended: "warn",
  not_yet_in_force: "info",
};

export function ActStatusBadge({ status }: { status: string }) {
  const t = useTranslations("ActStatus");
  const label = t.has(status as never) ? t(status as never) : status;
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"} dot>
      {label}
    </Badge>
  );
}

export function ActTypeBadge({ type }: { type: string }) {
  const t = useTranslations("ActType");
  return (
    <Badge tone="primary">
      {t.has(type as never) ? t(type as never) : type}
    </Badge>
  );
}

/**
 * official: true / false / null (unknown in the source). outdated: made for an older edition.
 * An AI translation is always "unofficial" (CLAUDE.md rule 4).
 */
export function TranslationBadge({
  official,
  outdated = false,
}: {
  official: boolean | null;
  outdated?: boolean;
}) {
  const t = useTranslations("Translation");
  return (
    <span className="inline-flex flex-wrap gap-1">
      {official === true && <Badge tone="ok">{t("official")}</Badge>}
      {official === false && <Badge tone="accent">{t("unofficial")}</Badge>}
      {official === null && <Badge tone="neutral">{t("unknown")}</Badge>}
      {outdated && <Badge tone="warn">{t("outdated")}</Badge>}
    </span>
  );
}

export type ReviewStatus = "draft" | "ai_checked" | "lawyer_approved";

const REVIEW_TONE: Record<ReviewStatus, BadgeTone> = {
  draft: "neutral",
  ai_checked: "info",
  lawyer_approved: "ok",
};

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const t = useTranslations("Review");
  return (
    <Badge tone={REVIEW_TONE[status]} dot title={t("label")}>
      {t(status)}
    </Badge>
  );
}
