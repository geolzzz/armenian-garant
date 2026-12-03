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
      <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
        {title}
      </h1>
      {lead && <p className="text-muted max-w-3xl">{lead}</p>}
      {children}
    </div>
  );
}
