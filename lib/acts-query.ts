// URL <-> filter conversion for the act list, shared by the page, its client parts and /api/acts.
import type { ActListFilters, ActSort } from "./data/types";

export const PAGE_SIZE = 20;
export const SORTS: ActSort[] = [
  "changed_desc",
  "adopted_desc",
  "adopted_asc",
  "title",
];
export const FILTER_KEYS = [
  "q",
  "type",
  "status",
  "organ",
  "from",
  "to",
  "sort",
] as const;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(params: Params, key: string): string | undefined {
  const v = params instanceof URLSearchParams ? params.get(key) : params[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim() || undefined;
}

const year = (s?: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n > 1800 && n < 2200 ? n : undefined;
};

export function filtersFromParams(params: Params): ActListFilters {
  const sort = get(params, "sort") as ActSort | undefined;
  return {
    query: get(params, "q")?.slice(0, 200),
    type: get(params, "type"),
    status: get(params, "status"),
    organ: get(params, "organ"),
    yearFrom: year(get(params, "from")),
    yearTo: year(get(params, "to")),
    sort: sort && SORTS.includes(sort) ? sort : undefined,
  };
}

/** Canonical query string of the filters (empty values dropped, fixed key order). */
export function paramsFromFilters(f: ActListFilters): string {
  const p = new URLSearchParams();
  if (f.query) p.set("q", f.query);
  if (f.type) p.set("type", f.type);
  if (f.status) p.set("status", f.status);
  if (f.organ) p.set("organ", f.organ);
  if (f.yearFrom) p.set("from", String(f.yearFrom));
  if (f.yearTo) p.set("to", String(f.yearTo));
  if (f.sort) p.set("sort", f.sort);
  return p.toString();
}
