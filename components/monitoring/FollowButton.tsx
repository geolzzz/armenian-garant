"use client";

import { useTranslations } from "next-intl";
import { isFollowed, toggleFollow, useFollows } from "@/lib/client/follows";
import type { Follows } from "@/lib/monitoring/match";
import { cn } from "../ui/cn";

/** "Follow" / "Following" for a sphere, an act (by base id) or a norm ("{base}:art{N}"). */
export default function FollowButton({
  kind,
  value,
  name,
  className,
}: {
  kind: keyof Follows;
  value: string | number;
  /** What is followed, for screen readers ("Labour relations", "Civil Code, Article 15"). */
  name: string;
  className?: string;
}) {
  const t = useTranslations("Monitor");
  const on = isFollowed(useFollows(), kind, value);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? t("unfollowName", { name }) : t("followName", { name })}
      onClick={() => toggleFollow(kind, value)}
      className={cn(
        "border px-2 py-0.5 text-[13px] whitespace-nowrap",
        on
          ? "border-primary bg-primary text-primary-fg"
          : "border-border text-primary hover:border-primary",
        className,
      )}
    >
      {on ? t("following") : t("follow")}
    </button>
  );
}
