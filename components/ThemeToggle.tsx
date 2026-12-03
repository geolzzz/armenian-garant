"use client";

import { useTranslations } from "next-intl";
import { MoonIcon, SunIcon } from "./ui/icons";

/** Flips data-theme on <html> and remembers the choice. The icon follows the CSS, not state. */
export default function ThemeToggle() {
  const t = useTranslations("Theme");
  function toggle() {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t("toggle")}
      title={t("toggle")}
      className="text-muted hover:text-fg hover:bg-surface-2 inline-flex size-10 items-center justify-center rounded-lg"
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </button>
  );
}
