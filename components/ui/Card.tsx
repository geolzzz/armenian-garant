import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export default function Card({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "border-border bg-surface shadow-card rounded-xl border",
        className,
      )}
      {...props}
    />
  );
}
