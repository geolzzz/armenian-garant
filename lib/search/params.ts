// URL <-> search parameters, shared by the results page, the advanced form and /api/search.
import type { MatchMode, SearchParams } from "./engine";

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

const MODES: MatchMode[] = ["auto", "all", "any", "phrase"];

export function searchParamsFrom(params: Params): SearchParams {
  const mode = get(params, "mode") as MatchMode | undefined;
  const lang = get(params, "lang");
  return {
    q: (get(params, "q") ?? "").slice(0, 300),
    type: get(params, "type"),
    status: get(params, "status"),
    organ: get(params, "organ"),
    yearFrom: year(get(params, "from")),
    yearTo: year(get(params, "to")),
    lang: lang === "hy" || lang === "ru" || lang === "en" ? lang : undefined,
    mode: mode && MODES.includes(mode) ? mode : undefined,
    scope: get(params, "scope") === "titles" ? "titles" : undefined,
    actId: Number(get(params, "act")) || undefined,
    group: (["laws", "sub"] as const).find((g) => g === get(params, "group")),
    within: get(params, "within")?.slice(0, 300),
    sort: get(params, "sort") === "date" ? "date" : undefined,
  };
}

export function queryStringOf(p: Partial<SearchParams>): string {
  const u = new URLSearchParams();
  if (p.q) u.set("q", p.q);
  if (p.mode && p.mode !== "auto") u.set("mode", p.mode);
  if (p.scope === "titles") u.set("scope", "titles");
  if (p.type) u.set("type", p.type);
  if (p.status) u.set("status", p.status);
  if (p.organ) u.set("organ", p.organ);
  if (p.yearFrom) u.set("from", String(p.yearFrom));
  if (p.yearTo) u.set("to", String(p.yearTo));
  if (p.lang) u.set("lang", p.lang);
  if (p.actId) u.set("act", String(p.actId));
  if (p.group) u.set("group", p.group);
  if (p.within) u.set("within", p.within);
  if (p.sort === "date") u.set("sort", "date");
  return u.toString();
}
