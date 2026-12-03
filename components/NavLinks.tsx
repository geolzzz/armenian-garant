"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui/cn";

export default function NavLinks({
  links,
}: {
  links: { href: string; label: string; wide?: boolean }[];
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
              "items-center border-b-[3px] px-3 pt-[3px] text-sm whitespace-nowrap",
              // Links that only fit beside the search box on wide screens (all are in the menu).
              l.wide ? "hidden min-[1400px]:flex" : "flex",
              active
                ? "border-band-fg text-band-fg font-semibold"
                : "text-band-muted hover:text-band-fg border-transparent",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </>
  );
}
