"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DocMatch } from "@/lib/ai/schema";
import type { Lang } from "@/lib/data/types";
import type { Hit } from "@/lib/search/engine";
import { normAnchor, parseJump } from "@/lib/search/citation";
import { cn } from "../ui/cn";
import { CloseIcon, SearchIcon } from "../ui/icons";
import { ACT_LOADED } from "./ActChunks";

type Scope = "all" | "titles";

const reduceMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Briefly marks the element a jump landed on. */
export function flash(el: Element) {
  el.removeAttribute("data-flash");
  void (el as HTMLElement).offsetWidth;
  el.setAttribute("data-flash", "");
  window.setTimeout(() => el.removeAttribute("data-flash"), 1600);
}

/** The anchor that exists on the page for a typed number, from the most to the least precise. */
function jumpTarget(
  q: string,
): { id: string; article: string; part?: string; point?: string } | null {
  const j = parseJump(q);
  if (!j) return null;
  const tries: [string | undefined, string | undefined][] = [
    [j.part, j.point],
    [j.part, undefined],
    [undefined, undefined],
  ];
  for (const [part, point] of tries) {
    const id = normAnchor(j.article, part, point);
    if (document.getElementById(id))
      return { id, article: j.article, part, point };
  }
  return { id: "", article: j.article, part: j.part, point: j.point };
}

/** Ranges of the matched words inside one norm, in reading order. */
function rangesIn(root: Element, re: RegExp): Range[] {
  const out: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue ?? "";
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      out.push(r);
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  return out;
}

/**
 * Find in the document, like Ctrl+F but aware of the law's structure: a number ("15", "15.2",
 * "ст 15 ч 2") jumps to the norm; words find inflected forms through the search index
 * (the server returns the exact word forms it matched, which are then highlighted here).
 */
export default function DocSearch({
  actId,
  lang,
  ai = false,
}: {
  actId: number;
  lang: Lang;
  /** The model is configured: offer search by meaning. */
  ai?: boolean;
}) {
  const t = useTranslations("DocSearch");
  const input = useRef<HTMLInputElement>(null);
  const initialFind = useSearchParams().get("find")?.slice(0, 200) ?? "";
  const [q, setQ] = useState(initialFind);
  const [scope, setScope] = useState<Scope>("all");
  const [answer, setAnswer] = useState<{
    key: string;
    hits: Hit[];
    widened: boolean;
  } | null>(null);
  const [pos, setPos] = useState<{ of: unknown; i: number }>({
    of: null,
    i: 0,
  });
  const [markers, setMarkers] = useState<number[]>([]);
  // Search by meaning: asked for explicitly (it costs a model call), kept per query.
  const [semantic, setSemantic] = useState<{
    q: string;
    state: "loading" | "ok" | "failed";
    matches: DocMatch[];
  } | null>(null);
  // Bumped when the rest of a long act arrives, so matches and jumps see the whole text.
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    const on = () => setLoaded((n) => n + 1);
    window.addEventListener(ACT_LOADED, on);
    return () => window.removeEventListener(ACT_LOADED, on);
  }, []);

  const words = q.trim();
  // Coming from a search result: land on the match inside the linked norm, not the first one.
  const landOnHash = Boolean(initialFind) && words === initialFind.trim();
  const jump = useMemo(
    () => (words && typeof document !== "undefined" ? jumpTarget(words) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded`: the DOM grew
    [words, loaded],
  );
  const key = `${scope}|${words}`;
  const wantsWords = words.length >= 2 && !jump;
  const hits = wantsWords && answer?.key === key ? answer.hits : null;
  const loading = wantsWords && answer?.key !== key;
  const widened = Boolean(hits && answer?.widened);
  const supported = typeof CSS !== "undefined" && "highlights" in CSS;
  const canAskMeaning =
    ai &&
    !jump &&
    words.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length >= 2;
  const meaning = semantic?.q === words ? semantic : null;
  const meaningCtrl = useRef<AbortController | null>(null);

  async function askMeaning() {
    meaningCtrl.current?.abort();
    const ctrl = new AbortController();
    meaningCtrl.current = ctrl;
    const asked = words;
    setSemantic({ q: asked, state: "loading", matches: [] });
    try {
      const r = await fetch(
        `/api/acts/${actId}/semantic?${new URLSearchParams({ q: asked })}`,
        { signal: ctrl.signal },
      );
      if (!r.ok) throw new Error(String(r.status));
      const data = (await r.json()) as { matches: DocMatch[] };
      setSemantic({ q: asked, state: "ok", matches: data.matches });
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setSemantic({ q: asked, state: "failed", matches: [] });
    }
  }

  function jumpTo(anchor: string) {
    const el = document.getElementById(anchor);
    if (!el) return;
    history.replaceState(null, "", `#${anchor}`);
    el.scrollIntoView({
      block: "start",
      behavior: reduceMotion() ? "auto" : "smooth",
    });
    flash(el);
  }

  // Words go to the index (debounced); numbers are resolved on the page.
  useEffect(() => {
    if (!wantsWords) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const r = await fetch(
          `/api/acts/${actId}/search?${new URLSearchParams({ q: words, scope })}`,
          { signal: ctrl.signal },
        );
        const data = (await r.json()) as { hits?: Hit[]; widened?: boolean };
        setAnswer({
          key,
          hits: data.hits ?? [],
          widened: Boolean(data.widened),
        });
      } catch (e) {
        if ((e as Error).name !== "AbortError")
          setAnswer({ key, hits: [], widened: false });
      }
    }, 250);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [wantsWords, words, scope, key, actId]);

  // Matched word forms -> ranges in the rendered text (the text is already on the page).
  const found = useMemo(() => {
    const list: { range: Range; hit: number }[] = [];
    if (!hits) return { list, start: 0 };
    hits.forEach((h, i) => {
      const forms = [...new Set(h.words)]
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
      if (forms.length === 0) return;
      const re = new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${forms.map(escapeRe).join("|")})(?![\\p{L}\\p{N}])`,
        "giu",
      );
      const root =
        (scope === "titles" && document.getElementById(`${h.anchor}-h`)) ||
        document.getElementById(h.anchor);
      if (root)
        for (const range of rangesIn(root, re)) list.push({ range, hit: i });
    });
    let start = 0;
    if (landOnHash && window.location.hash) {
      const target = document.getElementById(
        decodeURIComponent(window.location.hash.slice(1)),
      );
      const idx = target
        ? list.findIndex((r) => target.contains(r.range.startContainer))
        : -1;
      if (idx >= 0) start = idx;
    }
    return { list, start };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded`: the DOM grew
  }, [hits, scope, landOnHash, loaded]);
  const ranges = found.list;
  const current = pos.of === found ? pos.i : found.start;

  // Paint highlights and scroll to the current match.
  useEffect(() => {
    if (!supported) return;
    const all = CSS.highlights;
    if (ranges.length === 0) {
      all.delete("doc-search");
      all.delete("doc-search-current");
      return;
    }
    all.set("doc-search", new Highlight(...ranges.map((r) => r.range)));
    const cur = ranges[current];
    if (cur) all.set("doc-search-current", new Highlight(cur.range));
  }, [ranges, current, supported]);

  useEffect(() => {
    const cur = ranges[current];
    if (!cur) return;
    const rect = cur.range.getBoundingClientRect();
    const top =
      rect.top + window.scrollY - window.innerHeight / 2 + rect.height / 2;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: reduceMotion() ? "auto" : "smooth",
    });
  }, [ranges, current]);

  // Positions of matches along the page, for the marks beside the scrollbar.
  useEffect(() => {
    function measure() {
      const h = document.documentElement.scrollHeight;
      setMarkers(
        ranges.map(
          (r) => (r.range.getBoundingClientRect().top + window.scrollY) / h,
        ),
      );
    }
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [ranges]);

  // Clear highlights when leaving the page.
  useEffect(
    () => () => {
      if (typeof CSS !== "undefined" && "highlights" in CSS) {
        CSS.highlights.delete("doc-search");
        CSS.highlights.delete("doc-search-current");
      }
    },
    [],
  );

  // Ctrl/Cmd+F opens this search first; pressed again inside it, the browser's own find opens.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "f" &&
        document.activeElement !== input.current
      ) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = useCallback(
    (delta: number) => {
      if (ranges.length === 0) return;
      setPos({
        of: found,
        i: (current + delta + ranges.length) % ranges.length,
      });
    },
    [ranges.length, found, current],
  );

  function doJump() {
    if (!jump?.id) return;
    const el = document.getElementById(jump.id);
    if (!el) return;
    history.replaceState(null, "", `#${jump.id}`);
    el.scrollIntoView({
      block: "start",
      behavior: reduceMotion() ? "auto" : "smooth",
    });
    flash(el);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (jump) doJump();
      else go(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setQ("");
      input.current?.blur();
    }
  }

  const jumpLabel = jump
    ? [
        t("article", { n: jump.article }),
        jump.part && t("part", { n: jump.part }),
        jump.point && t("point", { n: jump.point }),
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  const articlesWithHits = hits
    ? hits.filter((_, i) => ranges.some((r) => r.hit === i))
    : [];
  const status = !q.trim()
    ? ""
    : jump
      ? jump.id
        ? t("jumpTo", { target: jumpLabel })
        : t("jumpMissing")
      : loading && !hits
        ? ""
        : ranges.length
          ? t("counter", { current: current + 1, total: ranges.length })
          : hits
            ? t("none")
            : "";

  return (
    <div
      role="search"
      aria-label={t("label")}
      className="bg-bg border-fg sticky top-[59px] z-20 -mx-4 border-b-2 px-4 pt-2 pb-2 sm:top-[67px] lg:mx-0 lg:px-0"
    >
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <span
            aria-hidden
            className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          >
            <SearchIcon />
          </span>
          <input
            ref={input}
            type="search"
            data-search-input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("placeholder")}
            aria-label={t("label")}
            aria-describedby="doc-search-status"
            enterKeyHint={jump ? "go" : "search"}
            className="border-border-strong bg-surface text-fg placeholder:text-muted focus-visible:border-primary h-11 w-full rounded-[4px] border pr-3 pl-10 text-[15px] [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
        <div
          className="border-border-strong hidden h-11 shrink-0 overflow-hidden rounded-[4px] border sm:flex"
          role="group"
        >
          {(["all", "titles"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scope === s}
              onClick={() => setScope(s)}
              className={cn(
                "px-3 text-sm",
                scope === s
                  ? "bg-primary text-primary-fg"
                  : "hover:bg-surface-2",
              )}
            >
              {s === "all" ? t("scopeAll") : t("scopeTitles")}
            </button>
          ))}
        </div>
        {jump?.id ? (
          <button
            type="button"
            onClick={doJump}
            className="bg-primary text-primary-fg h-11 shrink-0 rounded-[4px] px-4 text-sm font-semibold"
          >
            {jumpLabel}
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={ranges.length === 0}
              aria-label={t("prev")}
              title={t("prev")}
              className="border-border-strong hover:bg-surface-2 inline-flex size-11 items-center justify-center rounded-[4px] border text-lg disabled:opacity-40"
            >
              <span aria-hidden>↑</span>
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={ranges.length === 0}
              aria-label={t("next")}
              title={t("next")}
              className="border-border-strong hover:bg-surface-2 inline-flex size-11 items-center justify-center rounded-[4px] border text-lg disabled:opacity-40"
            >
              <span aria-hidden>↓</span>
            </button>
          </div>
        )}
        {q && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              input.current?.focus();
            }}
            aria-label={t("close")}
            title={t("close")}
            className="hover:bg-surface-2 inline-flex size-11 shrink-0 items-center justify-center rounded-[4px]"
          >
            <CloseIcon />
          </button>
        )}
      </div>

      <div className="mt-1.5 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <p
          id="doc-search-status"
          aria-live="polite"
          className={cn(
            "num",
            jump && !jump.id ? "text-accent" : "text-fg font-medium",
          )}
        >
          {status}
        </p>
        {widened && ranges.length > 0 && (
          <p className="text-muted">{t("widened")}</p>
        )}
        {!q && <p className="text-muted hidden md:block">{t("hint")}</p>}
        {canAskMeaning && !meaning && (
          <button
            type="button"
            onClick={askMeaning}
            className="text-primary font-medium hover:underline"
          >
            {t("semantic")}
          </button>
        )}
        {articlesWithHits.length > 1 && (
          <ul className="flex max-w-full gap-1 overflow-x-auto" lang={lang}>
            {articlesWithHits.slice(0, 40).map((h) => {
              const i = hits!.indexOf(h);
              const first = ranges.findIndex((r) => r.hit === i);
              const active = ranges[current]?.hit === i;
              return (
                <li key={h.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setPos({ of: found, i: first })}
                    title={h.title.map((s) => s.t).join("")}
                    className={cn(
                      "num rounded-[3px] border px-1.5 py-0.5 whitespace-nowrap",
                      active
                        ? "border-primary bg-primary text-primary-fg"
                        : "border-border hover:border-fg",
                    )}
                  >
                    {h.label.replace(/^\D+/, "") || h.label}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {meaning && (
        <div
          aria-live="polite"
          className="border-border-strong mt-2 max-h-[45vh] overflow-y-auto border-t pt-2 text-sm"
        >
          {meaning.state === "loading" && (
            <p className="text-muted">{t("semanticLoading")}</p>
          )}
          {meaning.state === "failed" && (
            <p className="text-muted">{t("semanticFailed")}</p>
          )}
          {meaning.state === "ok" &&
            (meaning.matches.length === 0 ? (
              <p className="text-muted">{t("semanticNone")}</p>
            ) : (
              <>
                <p className="sr-only">{t("semanticTitle")}</p>
                <ol className="flex flex-col gap-1.5">
                  {meaning.matches.map((m) => (
                    <li key={m.article}>
                      <button
                        type="button"
                        onClick={() => jumpTo(m.anchor)}
                        className="hover:bg-surface-2 grid w-full grid-cols-[6rem_minmax(0,1fr)] gap-x-3 rounded-[3px] px-1 py-1 text-left"
                      >
                        <span className="text-primary num font-semibold">
                          {t("article", { n: m.article })}
                        </span>
                        <span className="min-w-0">
                          <span lang={lang} className="font-medium">
                            {m.title}
                          </span>
                          <span className="text-muted block">{m.reason}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                <p className="text-muted mt-1.5 text-xs">{t("semanticNote")}</p>
              </>
            ))}
        </div>
      )}

      {/* Where the matches are along the page (desktop). */}
      {markers.length > 0 && (
        <div
          aria-hidden
          className="pointer-events-none fixed top-[67px] right-0 bottom-0 z-40 hidden w-1.5 md:block"
        >
          {markers.map((m, i) => (
            <span
              key={i}
              className={cn(
                "absolute right-0 h-[3px] w-full",
                i === current ? "bg-accent" : "bg-[var(--focus)]",
              )}
              style={{ top: `${(m * 100).toFixed(2)}%` }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
