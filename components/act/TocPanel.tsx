"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseJump } from "@/lib/search/citation";
import { cn } from "../ui/cn";
import { ACT_LOADED } from "./ActChunks";
import { flash } from "./DocSearch";

/** Fired on window with the article number in view (the links panel listens). */
export const ACT_CURRENT = "act:current";

interface Item {
  id: string;
  kind: string;
  number: string;
  label: string;
  title: string;
  context?: string;
  repealed: boolean;
}

const norm = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/և/g, "եւ").replace(/ё/g, "е");
const CHAPTER = /^(?:глава|гл\.?|գլուխ|chapter|ch\.?)\s*(\S+)$/i;
const SECTION = /^(?:раздел|разд\.?|բաժին|section)\s*(\S+)$/i;
const stemOf = (w: string) =>
  w.length > 5 ? w.slice(0, Math.max(4, w.length - 2)) : w;

function matchItems(items: Item[], q: string): Item[] {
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
  return items.filter((i) =>
    words.every((w) => norm(`${i.label} ${i.title}`).includes(w)),
  );
}

/** Items read from the rendered contents, with the chapter each one sits in. */
function readItems(root: HTMLElement): Item[] {
  return [...root.querySelectorAll<HTMLAnchorElement>("a[data-toc]")].map(
    (a) => {
      const group = a.closest("details")?.parentElement?.closest("details");
      const own = a.closest("summary") ? group : a.closest("details");
      const ctxLink = own?.querySelector<HTMLAnchorElement>(
        ":scope > summary a[data-toc]",
      );
      return {
        id: a.getAttribute("href")!.slice(1),
        kind: a.dataset.kind!,
        number: a.dataset.num!,
        label: a.firstElementChild?.textContent ?? "",
        title: a.querySelector("[data-title]")?.textContent ?? "",
        context: ctxLink
          ? (ctxLink.textContent ?? "").replace(/\s+/g, " ").trim()
          : undefined,
        repealed: a.classList.contains("line-through"),
      };
    },
  );
}

function open(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  history.replaceState(null, "", `#${id}`);
  el.scrollIntoView({ block: "start" });
  flash(el);
}

/**
 * The contents of an act: one copy for every screen size (a drawer on phones, a column on
 * desktops), chapters folded, the article in view highlighted, and a filter by number or words.
 */
export default function TocPanel({
  html,
  title,
  embedded,
}: {
  html: string;
  title: string;
  /** Inside the document panel, which has its own toggle on phones. */
  embedded?: boolean;
}) {
  const t = useTranslations("Toc");
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const found = useMemo(() => matchItems(items, q), [items, q]);

  // Scrollspy: highlight the article at the top of the screen, unfold its chapter, keep it in view.
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    let current: HTMLElement | null = null;
    let observer: IntersectionObserver | null = null;
    const visible = new Map<Element, number>();

    function mark(id: string) {
      const link = box!.querySelector<HTMLElement>(
        `a[data-toc][href="#${CSS.escape(id)}"]`,
      );
      if (!link || link === current) return;
      current?.removeAttribute("data-current");
      (current?.closest("summary") ?? current)?.removeAttribute("data-current");
      current = link;
      const row = link.closest("summary") ?? link;
      row.setAttribute("data-current", "");
      for (
        let d = link.closest("details");
        d;
        d = d.parentElement?.closest("details") ?? null
      )
        d.open = true;
      // Scroll the contents column only (not the page).
      const scroller = [
        box!,
        box!.closest<HTMLElement>("[data-toc-scroll]"),
      ].find(
        (el): el is HTMLElement =>
          !!el && el.scrollHeight > el.clientHeight + 1,
      );
      if (scroller) {
        const r = row.getBoundingClientRect();
        const s = scroller.getBoundingClientRect();
        if (r.top < s.top + 40 || r.bottom > s.bottom - 40)
          scroller.scrollTop += r.top - s.top - scroller.clientHeight / 3;
      }
      const art = id.match(/^art-([\d.]+)$/);
      window.dispatchEvent(
        new CustomEvent(ACT_CURRENT, { detail: { article: art?.[1] ?? null } }),
      );
    }

    function observe() {
      observer?.disconnect();
      visible.clear();
      observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting)
              visible.set(e.target, e.boundingClientRect.top);
            else visible.delete(e.target);
          }
          // The heading that has most recently passed the top band, else the first one below it.
          const tops = [...visible.keys()]
            .map((el) => [el, el.getBoundingClientRect().top] as const)
            .sort((a, b) => a[1] - b[1]);
          const passed = tops.filter(([, top]) => top <= 140).pop();
          const top = passed ?? tops[0];
          if (top) mark(top[0].id);
        },
        { rootMargin: "-80px 0px -55% 0px" },
      );
      document
        .querySelectorAll(
          "#act-text article[id], #act-text h2[id], #act-text h3[id]",
        )
        .forEach((el) => observer!.observe(el));
    }
    observe();
    window.addEventListener(ACT_LOADED, observe);
    return () => {
      observer?.disconnect();
      window.removeEventListener(ACT_LOADED, observe);
    };
  }, [html]);

  // A chapter link unfolds its chapter as well as jumping to it; on phones the drawer closes.
  function onClick(e: React.MouseEvent) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(
      "a[data-toc]",
    );
    if (!a) return;
    const d = a.closest("summary")?.parentElement as
      HTMLDetailsElement | undefined;
    if (d) {
      e.preventDefault();
      d.open = true;
      open(a.getAttribute("href")!.slice(1));
    }
    setMobileOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && found[0]) {
      e.preventDefault();
      open(found[0].id);
      setMobileOpen(false);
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
        ? list.current?.parentElement?.querySelector<HTMLElement>("input")
        : null)
    )?.focus();
  }

  return (
    <nav aria-label={title} className="flex flex-col gap-2">
      <button
        type="button"
        hidden={embedded}
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen((o) => !o)}
        className="border-fg flex items-center justify-between border-y-2 py-3 text-left font-semibold lg:hidden"
      >
        {title}
        <span
          aria-hidden
          className={cn(
            "text-muted transition-transform",
            mobileOpen && "rotate-90",
          )}
        >
          ▸
        </span>
      </button>
      <div
        className={cn(
          "flex-col gap-2 lg:flex",
          mobileOpen || embedded ? "flex" : "hidden",
        )}
      >
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (!items.length && root.current)
              setItems(readItems(root.current));
          }}
          onKeyDown={onKeyDown}
          placeholder={t("filter")}
          aria-label={t("filter")}
          className="border-border-strong bg-surface text-fg placeholder:text-muted focus-visible:border-primary h-9 w-full rounded-[4px] border px-2.5 font-sans text-[13px]"
        />
        {q.trim() && (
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
                      setMobileOpen(false);
                    }}
                    className={cn(
                      "toc-link block rounded-[3px] px-2 py-1.5 text-[13px] leading-snug",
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
        <div
          ref={root}
          onClick={onClick}
          className={cn(
            "max-h-[60vh] overflow-y-auto lg:max-h-none lg:overflow-visible",
            q.trim() && "hidden",
          )}
          // Built by lib/act-html.ts (tocHtml) from our own data, every text escaped there.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </nav>
  );
}
