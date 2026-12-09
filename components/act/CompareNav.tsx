"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

/** "Previous / next change" for the comparison screen; keys n and p (or Alt+↓ / Alt+↑). */
export default function CompareNav({ total }: { total: number }) {
  const t = useTranslations("Compare");
  const [at, setAt] = useState(0);
  // The change last jumped to: while it is on screen, next/previous step from it, since a long
  // article scrolled to its middle no longer has its top below the header.
  const cur = useRef(-1);

  useEffect(() => {
    const go = (dir: 1 | -1) => {
      const items = [
        ...document.querySelectorAll<HTMLElement>("[data-change]"),
      ];
      if (!items.length) return;
      const y = 120;
      let i: number;
      const c = cur.current;
      const r = c >= 0 && items[c] ? items[c].getBoundingClientRect() : null;
      if (r && r.bottom > 0 && r.top < window.innerHeight) {
        i = Math.min(items.length - 1, Math.max(0, c + dir));
      } else if (dir > 0) {
        i = items.findIndex((el) => el.getBoundingClientRect().top > y + 4);
        if (i < 0) i = items.length - 1;
      } else {
        const before = items.filter(
          (el) => el.getBoundingClientRect().top < y - 4,
        );
        i = Math.max(0, before.length - 1);
      }
      // To the highlighted words themselves (fix-review-01, A5): in a long article the change can
      // be screens below the article's start. The column shown (the right one on phones) is used.
      const marks = [
        ...items[i].querySelectorAll<HTMLElement>("[data-change-at]"),
      ].filter((el) => el.offsetParent !== null || el.getClientRects().length);
      const target = marks[0] ?? items[i];
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({
        block: marks[0] ? "center" : "start",
        behavior: reduce ? "auto" : "smooth",
      });
      items[i].focus({ preventScroll: true });
      cur.current = i;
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
