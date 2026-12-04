import { useTranslations } from "next-intl";

export default function SiteFooter() {
  const t = useTranslations("Site");
  return (
    <footer className="border-border text-muted border-t">
      <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 pt-6 pb-20 text-xs sm:flex-row sm:justify-between">
        <p>{t("sourceNote")}</p>
        <p className="shrink-0">{t("name")}</p>
      </div>
    </footer>
  );
}
