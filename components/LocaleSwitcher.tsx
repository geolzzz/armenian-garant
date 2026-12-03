"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { cn } from "./ui/cn";

const SHORT: Record<Locale, string> = { hy: "Հայ", ru: "Рус", en: "Eng" };
const FULL: Record<Locale, string> = {
  hy: "Հայերեն",
  ru: "Русский",
  en: "English",
};

export default function LocaleSwitcher({ className }: { className?: string }) {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("label")}
      className={cn(
        "border-border bg-surface-2 flex rounded-lg border p-0.5 text-xs",
        className,
      )}
    >
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          // Same page, other language.
          href={pathname}
          locale={locale}
          lang={locale}
          title={FULL[locale]}
          aria-current={locale === current ? "true" : undefined}
          className={cn(
            "rounded-md px-2 py-1.5 font-medium",
            locale === current
              ? "bg-surface text-fg shadow-card"
              : "text-muted hover:text-fg",
          )}
        >
          {SHORT[locale]}
        </Link>
      ))}
    </nav>
  );
}
