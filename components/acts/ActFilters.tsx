"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { paramsFromFilters, SORTS } from "@/lib/acts-query";
import type { ActFacets, ActListFilters } from "@/lib/data/types";
import Button from "../ui/Button";
import { Field, Input, Select } from "../ui/Field";
import { cn } from "../ui/cn";
import { FilterIcon } from "../ui/icons";

const SORT_LABEL = {
  changed_desc: "sortChanged",
  adopted_desc: "sortAdoptedDesc",
  adopted_asc: "sortAdoptedAsc",
  title: "sortTitle",
} as const;

/** Filter panel. Every change replaces the URL (no reload); the server renders the new list. */
export default function ActFilters({
  facets,
  value,
}: {
  facets: ActFacets;
  value: ActListFilters;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value.query ?? "");
  const first = useRef(true);

  function apply(next: Partial<ActListFilters>) {
    const qs = paramsFromFilters({ ...value, ...next });
    startTransition(() =>
      router.replace(qs ? `/acts?${qs}` : "/acts", { scroll: false }),
    );
  }

  // Title filter: apply after a short pause in typing.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(
      () => apply({ query: query.trim() || undefined }),
      300,
    );
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const label = (ns: "ActType" | "ActStatus" | "Organ", key: string) =>
    t.has(`${ns}.${key}` as never) ? t(`${ns}.${key}` as never) : key;
  const activeCount = [
    value.type,
    value.status,
    value.organ,
    value.yearFrom,
    value.yearTo,
  ].filter(Boolean).length;
  const years = facets.years;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input
          type="search"
          data-search-input
          aria-label={t("Acts.query")}
          placeholder={t("Acts.query")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1"
        />
        <Button
          variant="secondary"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="act-filters"
          className="lg:hidden"
        >
          <FilterIcon className="size-4" />
          {t("Acts.filters")}
          {activeCount > 0 && (
            <span className="bg-primary text-primary-fg rounded-full px-1.5 text-xs">
              {activeCount}
            </span>
          )}
        </Button>
      </div>

      <div
        id="act-filters"
        className={cn(
          "border-border grid-cols-1 gap-4 border-y py-4 sm:grid-cols-2 lg:grid lg:grid-cols-1 lg:border-t-0 lg:pt-0",
          open ? "grid" : "hidden",
          pending && "opacity-70",
        )}
      >
        <Field label={t("Acts.type")} htmlFor="f-type">
          <Select
            id="f-type"
            value={value.type ?? ""}
            onChange={(e) => apply({ type: e.target.value || undefined })}
          >
            <option value="">{t("Common.all")}</option>
            {facets.types.map((x) => (
              <option key={x} value={x}>
                {label("ActType", x)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("Acts.status")} htmlFor="f-status">
          <Select
            id="f-status"
            value={value.status ?? ""}
            onChange={(e) => apply({ status: e.target.value || undefined })}
          >
            <option value="">{t("Common.all")}</option>
            {[
              "active",
              "partially_active",
              "not_yet_in_force",
              "suspended",
              "lost_force",
            ].map((x) => (
              <option key={x} value={x} disabled={!facets.statuses.includes(x)}>
                {label("ActStatus", x)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("Acts.organ")} htmlFor="f-organ">
          <Select
            id="f-organ"
            value={value.organ ?? ""}
            onChange={(e) => apply({ organ: e.target.value || undefined })}
          >
            <option value="">{t("Common.all")}</option>
            {facets.organs.map((x) => (
              <option key={x} value={x}>
                {label("Organ", x)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("Acts.yearFrom")} htmlFor="f-from">
            <Input
              id="f-from"
              key={`from-${value.yearFrom ?? ""}`}
              type="number"
              inputMode="numeric"
              min={years?.min}
              max={years?.max}
              placeholder={years ? String(years.min) : ""}
              defaultValue={value.yearFrom ?? ""}
              onBlur={(e) =>
                apply({ yearFrom: Number(e.target.value) || undefined })
              }
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </Field>
          <Field label={t("Acts.yearTo")} htmlFor="f-to">
            <Input
              id="f-to"
              key={`to-${value.yearTo ?? ""}`}
              type="number"
              inputMode="numeric"
              min={years?.min}
              max={years?.max}
              placeholder={years ? String(years.max) : ""}
              defaultValue={value.yearTo ?? ""}
              onBlur={(e) =>
                apply({ yearTo: Number(e.target.value) || undefined })
              }
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </Field>
        </div>
        <Field label={t("Acts.sort")} htmlFor="f-sort">
          <Select
            id="f-sort"
            value={value.sort ?? "changed_desc"}
            onChange={(e) =>
              apply({ sort: e.target.value as ActListFilters["sort"] })
            }
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`Acts.${SORT_LABEL[s]}`)}
              </option>
            ))}
          </Select>
        </Field>
        {(activeCount > 0 || value.query) && (
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              setQuery("");
              startTransition(() => router.replace("/acts", { scroll: false }));
            }}
          >
            {t("Common.reset")}
          </Button>
        )}
      </div>
    </div>
  );
}
