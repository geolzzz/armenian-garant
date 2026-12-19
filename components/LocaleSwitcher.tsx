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

/** tone="band" on the blue header, "page" on a white surface (phone menu). */
export default function LocaleSwitcher({
  className,
  tone = "band",
}: {
  className?: string;
  tone?: "band" | "page";
}) {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();
  const pathname = usePathname();
  const band = tone === "band";

  return (
    <nav aria-label={t("label")} className={cn("flex text-sm", className)}>
      {routing.locales.map((locale) => {
        const active = locale === current;
        return (
          <Link
            key={locale}
            // Same page, other language.
            href={pathname}
            locale={locale}
            lang={locale}
            title={FULL[locale]}
            aria-current={active ? "true" : undefined}
            className={cn(
              "px-2 py-1.5",
              band
                ? active
                  ? "text-band-fg font-semibold underline decoration-2 underline-offset-[6px]"
                  : "text-band-muted hover:text-band-fg"
                : active
                  ? "text-primary font-semibold underline decoration-2 underline-offset-[6px]"
                  : "text-muted hover:text-fg",
            )}
          >
            {SHORT[locale]}
          </Link>
        );
      })}
    </nav>
  );
}
