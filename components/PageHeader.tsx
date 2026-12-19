import type { ReactNode } from "react";

export default function PageHeader({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-2 sm:mb-8">
      <h1 className="display text-[34px] sm:text-[44px]">{title}</h1>
      {lead && <p className="text-muted max-w-[62ch]">{lead}</p>}
      {children}
    </div>
  );
}
