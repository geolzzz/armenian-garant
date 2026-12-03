import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import HeaderSearch from "./HeaderSearch";
import LocaleSwitcher from "./LocaleSwitcher";
import Logo from "./Logo";
import MobileMenu from "./MobileMenu";
import NavLinks from "./NavLinks";
import ThemeToggle from "./ThemeToggle";

export default async function SiteHeader() {
  const t = await getTranslations();
  const links = [
    { href: "/acts", label: t("Nav.acts") },
    { href: "/search", label: t("Nav.search") },
    { href: "/ask", label: t("Nav.ask") },
    { href: "/faq", label: t("Nav.faq") },
  ];

  return (
    <header className="border-border bg-bg/85 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <Logo className="size-8" />
          <span className="font-serif text-[15px] leading-tight font-semibold sm:text-base">
            {t("Site.name")}
          </span>
        </Link>
        <nav
          aria-label={t("Nav.main")}
          className="ml-4 hidden items-center gap-1 md:flex"
        >
          <Suspense>
            <NavLinks links={links} />
          </Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <Suspense>
            <HeaderSearch />
          </Suspense>
          <Suspense>
            <LocaleSwitcher className="hidden sm:flex" />
          </Suspense>
          <ThemeToggle />
          <Suspense>
            <MobileMenu links={[{ href: "/", label: t("Nav.home") }, ...links]}>
              <LocaleSwitcher className="w-fit" />
            </MobileMenu>
          </Suspense>
        </div>
      </div>
    </header>
  );
}
