"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

const LABELS: Record<Locale, string> = {
  hy: "Հայերեն",
  ru: "Русский",
  en: "English",
};

export default function LocaleSwitcher() {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")} className="flex gap-1 text-sm">
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          // Same page, other language.
          href={pathname}
          locale={locale}
          aria-current={locale === current ? "true" : undefined}
          className={
            locale === current
              ? "bg-foreground text-background rounded px-2 py-1 font-semibold"
              : "rounded px-2 py-1 hover:underline"
          }
        >
          {LABELS[locale]}
        </Link>
      ))}
    </nav>
  );
}
