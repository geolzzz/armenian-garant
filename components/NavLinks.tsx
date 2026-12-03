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
              "flex items-center border-b-[3px] px-3 pt-[3px] text-sm whitespace-nowrap",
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
