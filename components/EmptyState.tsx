import type { ReactNode } from "react";

export default function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="border-border-strong flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
      {icon && (
        <div className="text-muted bg-surface-2 rounded-full p-3">{icon}</div>
      )}
      <p className="font-medium">{title}</p>
      {children && (
        <div className="text-muted max-w-md text-sm">{children}</div>
      )}
    </div>
  );
}
