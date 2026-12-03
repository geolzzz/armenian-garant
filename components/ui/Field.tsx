import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import { cn } from "./cn";

const CONTROL =
  "h-10 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(CONTROL, className)} {...props} />;
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(CONTROL, "appearance-auto pr-8", className)}
      {...props}
    >
      {children}
    </select>
  );
}

/** Label above a control. */
export function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-muted text-xs font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
