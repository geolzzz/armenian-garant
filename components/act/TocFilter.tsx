"use client";

import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { parseJump } from "@/lib/search/citation";
import { cn } from "../ui/cn";
import { flash } from "./DocSearch";

export interface TocItem {
  id: string;
  kind: "section" | "chapter" | "article";
  number: string;
  label: string;
  title: string;
  /** Title of the chapter (or section) the item sits in. */
  context?: string;
  repealed?: boolean;
}

const norm = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/և/g, "եւ").replace(/ё/g, "е");
const CHAPTER = /^(?:глава|гл\.?|գլուխ|chapter|ch\.?)\s*(\S+)$/i;
const SECTION = /^(?:раздел|разд\.?|բաժին|section)\s*(\S+)$/i;

/** Words of a title match the start of words typed (endings differ in hy and ru). */
function stemOf(w: string) {
  return w.length > 5 ? w.slice(0, Math.max(4, w.length - 2)) : w;
}

function matchItems(items: TocItem[], q: string): TocItem[] {
  const query = norm(q.trim());
  if (!query) return [];
  const ch = query.match(CHAPTER);
  if (ch)
    return items.filter(
      (i) => i.kind === "chapter" && norm(i.number) === ch[1],
    );
  const sec = query.match(SECTION);
  if (sec)
    return items.filter(
      (i) => i.kind === "section" && norm(i.label).includes(sec[1]),
    );
  const jump = parseJump(query);
  if (jump) {
    const exact = items.filter(
      (i) => i.kind === "article" && i.number === jump.article,
    );
    const starts = items.filter(
      (i) =>
        i.kind === "article" &&
        i.number !== jump.article &&
        i.number.startsWith(jump.article),
    );
    return [...exact, ...starts].slice(0, 30);
  }
  const words = query
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(stemOf);
  return items.filter((i) => {
    const hay = norm(`${i.label} ${i.title}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Filter over the table of contents: an article or chapter by number or by words of its title. */
export default function TocFilter({
  items,
  children,
}: {
  items: TocItem[];
  children: React.ReactNode;
}) {
  const t = useTranslations("Toc");
  const [q, setQ] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => matchItems(items, q), [items, q]);

  function open(id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    history.replaceState(null, "", `#${id}`);
    el.scrollIntoView({ block: "start" });
    flash(el);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && found[0]) {
      e.preventDefault();
      open(found[0].id);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      list.current?.querySelector<HTMLElement>("a")?.focus();
    } else if (e.key === "Escape" && q) {
      e.preventDefault();
      e.stopPropagation();
      setQ("");
    }
  }

  function onListKey(e: React.KeyboardEvent<HTMLUListElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const links = [...(list.current?.querySelectorAll<HTMLElement>("a") ?? [])];
    const i = links.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? links[i + 1] : links[i - 1];
    (
      next ??
      (e.key === "ArrowUp"
        ? (list.current?.parentElement?.querySelector("input") as HTMLElement)
        : null)
    )?.focus();
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t("filter")}
        aria-label={t("filter")}
        className="border-border-strong bg-surface text-fg placeholder:text-muted focus-visible:border-primary h-9 w-full rounded-[4px] border px-2.5 text-[13px]"
      />
      {!q.trim() ? (
        children
      ) : (
        <>
          <p aria-live="polite" className="text-muted px-2 text-xs">
            {found.length
              ? t("matches", { count: found.length })
              : t("noMatch")}
          </p>
          <ul ref={list} onKeyDown={onListKey} className="flex flex-col">
            {found.slice(0, 60).map((i) => (
              <li key={i.id}>
                <a
                  href={`#${i.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    open(i.id);
                  }}
                  className={cn(
                    "hover:bg-surface-2 focus-visible:bg-surface-2 block rounded-[3px] px-2 py-1.5 text-[13px] leading-snug",
                    i.repealed && "line-through opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "font-medium",
                      i.kind === "article" ? "text-primary" : "text-fg",
                    )}
                  >
                    {i.label}
                  </span>{" "}
                  <span>{i.title}</span>
                  {i.context && (
                    <span className="text-muted block text-xs">
                      {i.context}
                    </span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
