"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui/cn";

export default function NavLinks({
  links,
}: {
  links: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  return (
    <>
      {links.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors",
              active
                ? "text-primary bg-primary-soft font-semibold"
                : "text-muted hover:text-fg hover:bg-surface-2",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </>
  );
}
