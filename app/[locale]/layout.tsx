import type { Metadata, Viewport } from "next";
import {
  Noto_Sans,
  Noto_Sans_Armenian,
  Noto_Serif,
  Noto_Serif_Armenian,
} from "next/font/google";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { locale as rootLocale } from "next/root-params";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import ThemeScript from "@/components/ThemeScript";
import HelpButton from "@/components/HelpButton";
import AccountSync from "@/components/account/AccountSync";
import SelectionTranslateGate from "@/components/translate/SelectionTranslateGate";
import { routing } from "@/i18n/routing";
import "../globals.css";

// Armenian families carry only Armenian glyphs; Latin and Cyrillic come from Noto Sans/Serif,
// so all three scripts share one design.
const sansHy = Noto_Sans_Armenian({
  subsets: ["armenian"],
  axes: ["wdth"],
  variable: "--font-sans-hy",
});
const sans = Noto_Sans({
  subsets: ["latin", "cyrillic"],
  axes: ["wdth"],
  variable: "--font-sans-base",
});
const serifHy = Noto_Serif_Armenian({
  subsets: ["armenian"],
  variable: "--font-serif-hy",
});
const serif = Noto_Serif({
  subsets: ["latin", "cyrillic"],
  variable: "--font-serif-base",
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Site");
  return {
    title: { default: t("name"), template: `%s · ${t("name")}` },
    description: t("description"),
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0b3a8f" },
    { media: "(prefers-color-scheme: dark)", color: "#10182a" },
  ],
};

export default async function LocaleLayout({
  children,
}: LayoutProps<"/[locale]">) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations("Nav");

  return (
    <html
      lang={locale}
      // ThemeScript sets data-theme before hydration.
      suppressHydrationWarning
      className={`${sansHy.variable} ${sans.variable} ${serifHy.variable} ${serif.variable} h-full antialiased`}
    >
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="bg-primary text-primary-fg sr-only z-50 rounded-lg px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t("skipToContent")}
        </a>
        <NextIntlClientProvider>
          <SiteHeader />
          <KeyboardShortcuts />
          <main
            id="main"
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-10"
          >
            {children}
          </main>
          <SiteFooter />
          <HelpButton />
          <AccountSync />
          <Suspense fallback={null}>
            <SelectionTranslateGate />
          </Suspense>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
