import type { ReactNode } from "react";

export default function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border-border-strong text-muted bg-surface-2 rounded border px-1.5 font-mono text-[11px] leading-5">
      {children}
    </kbd>
  );
}
