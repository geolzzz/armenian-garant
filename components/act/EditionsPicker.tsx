"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "../ui/cn";

export interface EditionRow {
  key: string;
  /** Edition id when its text is in the store (comparable, opens here). */
  id: number | null;
  iso: string;
  day: string;
  num: string | null;
  changingHref: string | null;
  /** Where the text of this edition opens (here or on ARLIS), null when there is none. */
  textHref: string | null;
  external: boolean;
  current: boolean;
  shown: boolean;
  future: boolean;
}

/**
 * Editions by year with checkboxes: two ticked editions can be compared. A date field finds the
 * edition that a date falls into.
 */
export default function EditionsPicker({
  storeId,
  rows,
  compact,
}: {
  storeId: number;
  rows: EditionRow[];
  compact?: boolean;
}) {
  const t = useTranslations("Act");
  const router = useRouter();
  const [picked, setPicked] = useState<number[]>([]);
  const [found, setFound] = useState<string | null>(null);
  const years = new Map<string, EditionRow[]>();
  for (const r of rows) {
    const y = r.future ? t("editionsFuture") : r.iso.slice(0, 4);
    years.set(y, [...(years.get(y) ?? []), r]);
  }
  const toggle = (id: number) =>
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id],
    );
  const compare = () => {
    // Older first: rows are newest first.
    const [a, b] = [...picked].sort(
      (x, y) =>
        rows.findIndex((r) => r.id === y) - rows.findIndex((r) => r.id === x),
    );
    router.push(`/acts/${storeId}/compare?from=${a}&to=${b}`);
  };

  return (
    <div className={cn("flex flex-col", compact ? "gap-3" : "gap-5")}>
      <form
        className="flex flex-wrap items-center gap-2 px-2 text-[13px]"
        onSubmit={(e) => e.preventDefault()}
      >
        <label htmlFor={`ed-date-${storeId}`} className="text-muted">
          {t("editionsFind")}
        </label>
        <input
          id={`ed-date-${storeId}`}
          type="date"
          className="border-border rounded-[3px] border bg-transparent px-1.5 py-0.5"
          onChange={(e) => {
            const v = e.target.value;
            const hit = v
              ? rows.find((r) => !r.future && r.iso <= v)
              : undefined;
            setFound(hit?.key ?? null);
            if (hit)
              document
                .getElementById(`ed-${storeId}-${hit.key}`)
                ?.scrollIntoView({ block: "center", behavior: "smooth" });
          }}
        />
      </form>
      {picked.length === 2 && (
        <button
          type="button"
          onClick={compare}
          className="bg-primary text-primary-fg hover:bg-primary-hover sticky top-2 z-10 mx-2 rounded-[3px] px-3 py-1.5 text-sm font-semibold"
        >
          {t("editionsCompare")}
        </button>
      )}
      {picked.length === 1 && (
        <p className="text-muted px-2 text-xs">{t("editionsPickSecond")}</p>
      )}
      {[...years].map(([year, items]) => (
        <section key={year} aria-label={year}>
          <h3
            className={cn(
              "border-border num border-b px-2 pb-1 text-sm font-semibold",
              items[0]?.future && "text-accent",
            )}
          >
            {year}
          </h3>
          <ul className="flex flex-col">
            {items.map((e) => (
              <li
                key={e.key}
                id={`ed-${storeId}-${e.key}`}
                className={cn(
                  "border-border flex items-start gap-2 border-b px-2 py-1.5 text-[13px]",
                  e.shown && "bg-primary-soft",
                  e.future && "bg-accent-soft",
                  found === e.key && "outline-primary outline-2",
                )}
              >
                {e.id ? (
                  <input
                    type="checkbox"
                    aria-label={t("editionsPick", { date: e.day })}
                    checked={picked.includes(e.id)}
                    onChange={() => toggle(e.id!)}
                    className="mt-1"
                  />
                ) : (
                  <span className="w-[13px] shrink-0" />
                )}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="num flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{e.day}</span>
                    {e.num &&
                      (e.changingHref ? (
                        <a
                          href={e.changingHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t("onArlis")}
                          className="text-primary decoration-dotted hover:underline"
                        >
                          {e.num}
                        </a>
                      ) : (
                        <span>{e.num}</span>
                      ))}
                  </span>
                  {e.shown ? (
                    <span className="text-primary text-xs font-semibold">
                      {e.current ? t("editionThis") : t("editionShown")}
                    </span>
                  ) : e.textHref ? (
                    e.external ? (
                      <a
                        href={e.textHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted hover:text-fg text-xs underline-offset-2 hover:underline"
                      >
                        {t("editionTextArlis")}
                      </a>
                    ) : (
                      <Link
                        href={e.textHref}
                        className="text-primary text-xs underline-offset-2 hover:underline"
                      >
                        {e.current ? t("editionCurrent") : t("editionText")}
                      </Link>
                    )
                  ) : (
                    <span className="text-muted text-xs">
                      {t("editionNoText")}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
