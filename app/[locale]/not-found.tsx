import { useTranslations } from "next-intl";
import { buttonClass } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("Common");
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-accent font-serif text-6xl font-semibold">404</p>
      <h1 className="text-xl font-semibold">{t("notFoundTitle")}</h1>
      <p className="text-muted">{t("notFoundLead")}</p>
      <Link href="/" className={buttonClass()}>
        {t("toHome")}
      </Link>
    </div>
  );
}
