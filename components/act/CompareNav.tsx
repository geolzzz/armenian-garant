"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/** "Previous / next change" for the comparison screen; keys n and p (or Alt+↓ / Alt+↑). */
export default function CompareNav({ total }: { total: number }) {
  const t = useTranslations("Compare");
  const [at, setAt] = useState(0);

  useEffect(() => {
    const go = (dir: 1 | -1) => {
      const items = [
        ...document.querySelectorAll<HTMLElement>("[data-change]"),
      ];
      if (!items.length) return;
      const y = 120;
      let i: number;
      if (dir > 0) {
        i = items.findIndex((el) => el.getBoundingClientRect().top > y + 4);
        if (i < 0) i = items.length - 1;
      } else {
        const before = items.filter(
          (el) => el.getBoundingClientRect().top < y - 4,
        );
        i = Math.max(0, before.length - 1);
      }
      items[i].scrollIntoView({ block: "start", behavior: "smooth" });
      items[i].focus({ preventScroll: true });
      setAt(i + 1);
    };
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "n" || (e.altKey && e.key === "ArrowDown")) {
        e.preventDefault();
        go(1);
      } else if (e.key === "p" || (e.altKey && e.key === "ArrowUp")) {
        e.preventDefault();
        go(-1);
      }
    };
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-compare-go]",
      );
      if (b) go(b.dataset.compareGo === "next" ? 1 : -1);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, []);

  if (!total) return null;
  const btn =
    "border-border hover:border-fg rounded-[3px] border px-3 py-1.5 text-sm disabled:opacity-40";
  return (
    <div
      className="flex items-center gap-2"
      aria-label={t("navLabel")}
      role="group"
    >
      <button
        type="button"
        data-compare-go="prev"
        className={btn}
        aria-keyshortcuts="p"
      >
        {t("prevChange")}
      </button>
      <button
        type="button"
        data-compare-go="next"
        className={btn}
        aria-keyshortcuts="n"
      >
        {t("nextChange")}
      </button>
      <span className="text-muted num text-sm" aria-live="polite">
        {at ? t("changeOf", { n: at, total }) : t("changesTotal", { total })}
      </span>
    </div>
  );
}
