"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { useBookmarks } from "@/lib/client/bookmarks";
import { useJournal } from "@/lib/client/journal";
import { entryTitle } from "./titles";
import { cn } from "./ui/cn";

const ICONS = {
  journal: <path d="M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Z" />,
  bookmarks: <path d="M6 4h12v16l-6-4-6 4V4Z" />,
};

/** A header button with a panel below it; outside click and Escape close it. */
function Menu({
  icon,
  label,
  children,
}: {
  icon: keyof typeof ICONS;
  label: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) =>
      !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "text-band-muted hover:text-band-fg inline-flex size-10 items-center justify-center",
          open && "text-band-fg",
        )}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {ICONS[icon]}
        </svg>
      </button>
      {open && (
        <div className="bg-surface text-fg border-fg absolute top-12 right-0 z-40 w-80 rounded-[4px] border p-2 shadow-lg">
          <p className="border-border mb-1 border-b px-2 pb-2 text-sm font-semibold">
            {label}
          </p>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const row =
  "hover:bg-surface-2 flex flex-col rounded-[3px] px-2 py-1.5 text-[13px] leading-snug";

/** Work journal and bookmarks, as small menus in the header (the profile is chosen on the home page). */
/** A document's title in the interface language (B1). */
function EntryTitle({ e }: { e: Parameters<typeof entryTitle>[0] }) {
  const locale = useLocale() as Parameters<typeof entryTitle>[1];
  const tt = entryTitle(e, locale);
  return (
    <span className="line-clamp-2 font-medium" lang={tt.lang}>
      {tt.text}
    </span>
  );
}

export default function HeaderMenus() {
  const t = useTranslations("Header");
  const journal = useJournal();
  const bookmarks = useBookmarks();

  return (
    <div className="hidden items-center xl:flex">
      <Menu icon="journal" label={t("journal")}>
        {(close) => (
          <div className="flex flex-col">
            {journal.length === 0 && (
              <p className="text-muted px-2 py-2 text-[13px]">
                {t("journalEmpty")}
              </p>
            )}
            {journal.slice(0, 8).map((e) =>
              e.kind === "doc" ? (
                <Link
                  key={`d${e.id}`}
                  href={`/acts/${e.id}`}
                  onClick={close}
                  className={row}
                >
                  <EntryTitle e={e} />
                  <span className="text-muted num text-xs">{e.number}</span>
                </Link>
              ) : (
                <Link
                  key={`${e.kind}${e.q}`}
                  href={
                    e.kind === "ask"
                      ? `/ask?q=${encodeURIComponent(e.q)}`
                      : `/search?q=${encodeURIComponent(e.q)}`
                  }
                  onClick={close}
                  className={row}
                >
                  <span className="text-muted text-xs">
                    {e.kind === "ask" ? t("kindAsk") : t("kindSearch")}
                  </span>
                  <span className="line-clamp-2">{e.q}</span>
                </Link>
              ),
            )}
            <Link
              href="/journal"
              onClick={close}
              className="text-primary px-2 pt-2 text-[13px] font-medium hover:underline"
            >
              {t("journalAll")}
            </Link>
          </div>
        )}
      </Menu>
      <Menu icon="bookmarks" label={t("bookmarks")}>
        {(close) => (
          <div className="flex flex-col">
            {bookmarks.length === 0 && (
              <p className="text-muted px-2 py-2 text-[13px]">
                {t("bookmarksEmpty")}
              </p>
            )}
            {bookmarks.slice(0, 10).map((b) => (
              <Link
                key={b.id}
                href={`/acts/${b.id}`}
                onClick={close}
                className={row}
              >
                <EntryTitle e={b} />
                <span className="text-muted num text-xs">{b.number}</span>
              </Link>
            ))}
            {bookmarks.length > 0 && (
              <Link
                href="/journal?tab=bookmarks"
                onClick={close}
                className="text-primary px-2 pt-2 text-[13px] font-medium hover:underline"
              >
                {t("bookmarksAll")}
              </Link>
            )}
          </div>
        )}
      </Menu>
    </div>
  );
}
