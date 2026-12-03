import type { ReactNode } from "react";
import { cn } from "./cn";

export type BadgeTone =
  "neutral" | "primary" | "ok" | "warn" | "danger" | "info" | "accent";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-transparent text-muted border-border-strong",
  primary: "bg-transparent text-primary border-primary/40",
  ok: "bg-ok-soft text-ok border-transparent",
  warn: "bg-warn-soft text-warn border-transparent",
  danger: "bg-danger-soft text-danger border-transparent",
  info: "bg-info-soft text-info border-transparent",
  accent: "bg-accent-soft text-accent border-transparent",
};

export default function Badge({
  tone = "neutral",
  dot = false,
  title,
  children,
  className,
}: {
  tone?: BadgeTone;
  /** Coloured dot before the text, so status is not told by colour alone. */
  dot?: boolean;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[3px] border px-1.5 text-xs leading-5 font-medium whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className="size-1.5 bg-current" />}
      {children}
    </span>
  );
}
