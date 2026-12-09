import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import AccountButton from "./account/AccountButton";
import HeaderMenus from "./HeaderMenus";
import HeaderSearch from "./HeaderSearch";
import LocaleSwitcher from "./LocaleSwitcher";
import Logo from "./Logo";
import MobileMenu from "./MobileMenu";
import NavLinks from "./NavLinks";
import ThemeToggle from "./ThemeToggle";

/** Blue band across the top, like the binding of a code book. */
export default async function SiteHeader() {
  const t = await getTranslations();
  // The header row uses short labels (Armenian ones are long); the menu has the full ones.
  const links = [
    { href: "/acts", label: t("Nav.actsShort") },
    { href: "/search", label: t("Nav.search") },
    { href: "/ask", label: t("Nav.ask") },
    { href: "/faq", label: t("Nav.faqShort") },
  ];
  const full = [
    { href: "/acts", label: t("Nav.acts") },
    { href: "/search", label: t("Nav.search") },
    { href: "/ask", label: t("Nav.ask") },
    { href: "/faq", label: t("Nav.faq") },
  ];
  // Only in the menu (the home page and the header icons lead to them on wide screens).
  const more = [
    { href: "/practice", label: t("Nav.practice") },
    { href: "/translate", label: t("Nav.translate") },
    { href: "/changes", label: t("Nav.changes") },
    { href: "/check", label: t("Nav.check") },
    { href: "/journal", label: t("Nav.journal") },
  ];

  return (
    <header className="bg-band text-band-fg sticky top-0 z-30 border-b-[3px] border-[var(--accent)]">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4 sm:h-16">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <Logo className="size-8" />
          <span className="display text-lg sm:text-xl">{t("Site.name")}</span>
        </Link>
        <nav
          aria-label={t("Nav.main")}
          className="ml-6 hidden h-full items-stretch xl:flex"
        >
          <Suspense>
            <NavLinks links={links} />
          </Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <Suspense>
            <HeaderSearch />
          </Suspense>
          <HeaderMenus />
          <Suspense>
            <AccountButton />
          </Suspense>
          <Suspense>
            <LocaleSwitcher className="hidden sm:flex" />
          </Suspense>
          <ThemeToggle />
          <Suspense>
            <MobileMenu
              links={[{ href: "/", label: t("Nav.home") }, ...full, ...more]}
            >
              <LocaleSwitcher tone="page" className="w-fit" />
            </MobileMenu>
          </Suspense>
        </div>
      </div>
    </header>
  );
}
