"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatDateTime } from "@/components/format";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { useAccount } from "@/lib/client/account";
import { removeBookmark, useBookmarks } from "@/lib/client/bookmarks";
import {
  clearJournal,
  useJournal,
  type JournalEntry,
} from "@/lib/client/journal";
import { entryTitle } from "../titles";
import { cn } from "../ui/cn";

type Tab = "all" | "doc" | "search" | "ask" | "bookmarks";
const TABS: Tab[] = ["all", "doc", "search", "ask", "bookmarks"];

const hrefOf = (e: JournalEntry) =>
  e.kind === "doc"
    ? `/acts/${e.id}`
    : `/${e.kind === "ask" ? "ask" : "search"}?q=${encodeURIComponent(e.q)}`;

/** The work journal (documents and queries, newest first) and the bookmarks, kept in this browser. */
export default function JournalView({ initial }: { initial: Tab }) {
  const t = useTranslations("Journal");
  const account = useAccount();
  const locale = useLocale() as "hy" | "ru" | "en";
  const [tab, setTab] = useState<Tab>(TABS.includes(initial) ? initial : "all");
  const journal = useJournal();
  const bookmarks = useBookmarks();
  const rows = tab === "all" ? journal : journal.filter((e) => e.kind === tab);
  const when = (iso: string) => formatDateTime(locale, iso);

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t("title")}
        className="border-fg flex flex-wrap border-b-2"
      >
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
              tab === k
                ? "border-primary font-semibold"
                : "text-muted hover:text-fg border-transparent",
            )}
          >
            {t(`tab_${k}`)}
          </button>
        ))}
      </div>

      {tab === "bookmarks" ? (
        bookmarks.length === 0 ? (
          <p className="text-muted py-4">{t("bookmarksEmpty")}</p>
        ) : (
          <ul>
            {bookmarks.map((b) => (
              <li
                key={b.id}
                className="border-border flex items-start gap-4 border-b py-3"
              >
                <span className="text-muted num w-28 shrink-0 text-xs">
                  {when(b.at)}
                </span>
                <Link
                  href={`/acts/${b.id}`}
                  className="hover:text-primary min-w-0 flex-1 hover:underline"
                  lang={entryTitle(b, locale).lang}
                >
                  <span className="font-medium">{entryTitle(b, locale).text}</span>
                  <span className="text-muted num ml-2 text-xs">
                    {b.number}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => removeBookmark(b.id)}
                  className="text-muted hover:text-danger shrink-0 text-xs underline"
                >
                  {t("remove")}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : rows.length === 0 ? (
        <p className="text-muted py-4">{t("empty")}</p>
      ) : (
        <>
          <ul>
            {rows.map((e) => (
              <li
                key={`${e.kind}-${e.kind === "doc" ? e.id : e.q}`}
                className="border-border flex items-start gap-4 border-b py-3"
              >
                <span className="text-muted num w-28 shrink-0 text-xs">
                  {when(e.at)}
                </span>
                <span className="text-muted w-24 shrink-0 text-xs">
                  {t(`kind_${e.kind}`)}
                </span>
                <Link
                  href={hrefOf(e)}
                  className="hover:text-primary min-w-0 flex-1 hover:underline"
                  lang={e.kind === "doc" ? entryTitle(e, locale).lang : undefined}
                >
                  {e.kind === "doc" ? (
                    <>
                      <span className="font-medium">{entryTitle(e, locale).text}</span>
                      <span className="text-muted num ml-2 text-xs">
                        {e.number}
                      </span>
                    </>
                  ) : (
                    e.q
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              if (confirm(t("clearConfirm")))
                clearJournal(tab === "all" ? undefined : [tab]);
            }}
            className="text-muted hover:text-danger self-start text-sm underline"
          >
            {t("clear")}
          </button>
        </>
      )}
      <p className="text-muted text-xs">{t(account.user ? "privacyAccount" : "privacy")}</p>
    </div>
  );
}
