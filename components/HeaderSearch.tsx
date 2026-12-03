"use client";

import { usePathname } from "@/i18n/navigation";
import SearchBox from "./SearchBox";

/** Compact search in the header; hidden where the page has its own big search box. */
export default function HeaderSearch() {
  const pathname = usePathname();
  if (pathname === "/" || pathname.startsWith("/search")) return null;
  return <SearchBox className="hidden w-56 lg:block xl:w-72" />;
}
