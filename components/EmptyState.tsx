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
    <div className="border-border flex items-start gap-4 border-y py-8">
      {icon && <div className="text-primary shrink-0">{icon}</div>}
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{title}</p>
        {children && (
          <div className="text-muted max-w-[60ch] text-sm">{children}</div>
        )}
      </div>
    </div>
  );
}
