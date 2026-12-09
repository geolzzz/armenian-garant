"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import type { Suggestion } from "@/lib/search/engine";
import Kbd from "./ui/Kbd";
import VoiceButton from "./VoiceButton";
import { cn } from "./ui/cn";
import { SearchIcon } from "./ui/icons";

const RECENT_KEY = "recent-searches";
const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
};
const saveRecent = (q: string) => {
  try {
    const list = [q, ...readRecent().filter((x) => x !== q)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {}
};

type Option =
  { kind: "suggestion"; s: Suggestion } | { kind: "recent"; q: string };

/**
 * The search box with autocomplete (WAI-ARIA combobox). While typing it shows a recognised
 * reference first («ГК 15» → the article), then matching acts and article titles. With an empty
 * field it shows recent searches and short tips. Enter on a pure reference opens it directly.
 */
export default function SearchBox({
  size = "md",
  defaultValue = "",
  autoFocus = false,
  className,
  within,
  keep,
}: {
  size?: "md" | "lg";
  defaultValue?: string;
  autoFocus?: boolean;
  className?: string;
  /** The query of the results on screen: offers "search in results". */
  within?: string;
  /** Query string of the filters to keep when searching in results. */
  keep?: string;
}) {
  const t = useTranslations("SearchBox");
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  // Last answer from the server; its "direct" link only counts for the exact query it answered.
  const [answer, setAnswer] = useState<{
    q: string;
    items: Suggestion[];
    direct?: string;
  }>({ q: "", items: [] });
  const typed = value.trim();
  const items = typed.length >= 2 ? answer.items : [];
  const direct = answer.q === typed ? answer.direct : undefined;
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLFormElement>(null);
  const lg = size === "lg";
  const [scope, setScope] = useState<"all" | "results">("all");

  // Fetch suggestions shortly after typing stops; ignore answers to older queries.
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/suggest?q=${encodeURIComponent(q)}&locale=${locale}`,
          { signal: ctrl.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          items: Suggestion[];
          direct?: string;
        };
        setAnswer({ q, items: data.items, direct: data.direct });
        setActive(-1);
      } catch {}
    }, 120);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, locale]);

  // Close when focus or a click leaves the box.
  useEffect(() => {
    const onDown = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const options: Option[] =
    value.trim().length >= 2
      ? items.map((s) => ({ kind: "suggestion" as const, s }))
      : recent.map((q) => ({ kind: "recent" as const, q }));

  function go(opt?: Option) {
    setOpen(false);
    if (opt?.kind === "suggestion") {
      saveRecent(value.trim());
      router.push(opt.s.href);
      return;
    }
    const q = (opt?.kind === "recent" ? opt.q : value).trim();
    if (opt?.kind === "recent") setValue(q);
    if (!q) return router.push("/search");
    saveRecent(q);
    if (scope === "results" && within && q !== within) {
      const u = new URLSearchParams(keep ?? "");
      u.set("q", q);
      u.set("within", within);
      return router.push(`/search?${u}`);
    }
    if (!opt && direct) return router.push(direct);
    router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    } else if (e.key === "Escape") {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
    }
  }

  const kindLabel = (k: Suggestion["kind"]) =>
    k === "norm"
      ? t("suggestNorm")
      : k === "act"
        ? t("suggestAct")
        : t("suggestArticle");
  const showPanel =
    open &&
    (options.length > 0 || value.trim().length < 2 || value.trim().length >= 2);

  return (
    <form
      ref={box}
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        go(active >= 0 ? options[active] : undefined);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t("label")}
      </label>
      <SearchIcon
        className={cn(
          "text-muted pointer-events-none absolute top-1/2 -translate-y-1/2",
          lg ? "left-4 size-6" : "left-3 size-[18px]",
        )}
      />
      <input
        id={id}
        type="search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        data-search-input
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setRecent(readRecent());
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        placeholder={lg ? t("placeholder") : t("placeholderShort")}
        aria-keyshortcuts="/"
        enterKeyHint="search"
        className={cn(
          "bg-surface text-fg placeholder:text-muted w-full rounded-[4px] border",
          "[&::-webkit-search-cancel-button]:hidden",
          lg
            ? cn(
                "border-fg h-14 border-2 pl-12 text-base sm:h-16 sm:pl-13 sm:text-lg",
                within ? "pr-36 sm:pr-[19rem]" : "pr-36 sm:pr-48",
              )
            : "h-9 border-transparent pr-9 pl-9 text-sm",
        )}
      />
      {lg ? (
        <div className="absolute top-1.5 right-1.5 bottom-1.5 flex items-center gap-1">
          {within && (
            <>
              <label htmlFor={`${id}-scope`} className="sr-only">
                {t("scope")}
              </label>
              <select
                id={`${id}-scope`}
                value={scope}
                onChange={(e) => setScope(e.target.value as "all" | "results")}
                className="text-muted hover:text-fg hidden h-full bg-transparent px-1 text-sm sm:block"
              >
                <option value="all">{t("scopeAll")}</option>
                <option value="results">{t("scopeResults")}</option>
              </select>
            </>
          )}
          <VoiceButton
            onText={(text) => {
              setValue(text);
              setOpen(false);
            }}
          />
          <button
            type="submit"
            className="bg-primary text-primary-fg hover:bg-primary-hover h-full rounded-[3px] px-4 font-semibold sm:px-7"
          >
            {t("submit")}
          </button>
        </div>
      ) : (
        <span
          className="absolute top-1/2 right-3 hidden -translate-y-1/2 sm:block"
          title={t("hotkey")}
        >
          <Kbd>/</Kbd>
        </span>
      )}

      {showPanel && (
        <div
          className={cn(
            "bg-surface text-fg border-fg absolute right-0 left-0 z-40 mt-1 overflow-hidden rounded-[4px] border-2 shadow-[0_12px_32px_rgb(13_20_36/0.18)]",
            !lg && "min-w-[22rem] lg:right-auto lg:w-[30rem]",
          )}
        >
          <ul
            id={listId}
            role="listbox"
            aria-label={t("label")}
            className="max-h-[60vh] overflow-y-auto"
          >
            {options.length > 0 && value.trim().length < 2 && (
              <li
                role="presentation"
                className="text-muted flex items-center justify-between px-4 pt-3 pb-1 text-xs"
              >
                <span>{t("recent")}</span>
                <button
                  type="button"
                  className="hover:text-fg underline"
                  onClick={() => {
                    localStorage.removeItem(RECENT_KEY);
                    setRecent([]);
                  }}
                >
                  {t("clearRecent")}
                </button>
              </li>
            )}
            {options.map((opt, i) => (
              <li
                key={i}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(opt);
                }}
                className={cn(
                  "border-border flex cursor-pointer gap-3 border-b px-4 py-2.5 last:border-b-0",
                  i === active && "bg-primary-soft",
                )}
              >
                {opt.kind === "suggestion" ? (
                  <>
                    <span
                      className={cn(
                        "mt-0.5 w-16 shrink-0 text-xs",
                        opt.s.kind === "norm"
                          ? "text-accent font-semibold"
                          : "text-muted",
                      )}
                    >
                      {kindLabel(opt.s.kind)}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span
                        lang={opt.s.lang}
                        className="truncate text-sm font-medium"
                      >
                        {opt.s.label}
                      </span>
                      {opt.s.sub && (
                        <span className="text-muted truncate text-xs">
                          {opt.s.sub}
                        </span>
                      )}
                    </span>
                    {i === 0 && opt.s.kind === "norm" && (
                      <span className="text-muted ml-auto hidden shrink-0 self-center text-xs sm:block">
                        {t("enterToOpen")}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-sm">{opt.q}</span>
                )}
              </li>
            ))}
          </ul>
          {value.trim().length >= 2 && items.length === 0 && (
            <p className="text-muted px-4 py-3 text-sm">{t("noSuggestions")}</p>
          )}
          {value.trim().length < 2 && (
            <div className="bg-surface-2 flex flex-col gap-1 px-4 py-3 text-[13px]">
              <p className="font-semibold">{t("tips")}</p>
              <p className="text-muted">{t("tipCitation")}</p>
              <p className="text-muted">{t("tipWords")}</p>
              <p className="text-muted">{t("tipPhrase")}</p>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
