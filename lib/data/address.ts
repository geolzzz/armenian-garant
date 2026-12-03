import type { NormAddress } from "./types";

const ADDRESS_RE = /^(\d+)(?::art([\w.-]+))?(?::p([\w.-]+))?(?::pt([\w.-]+))?$/;

/** Parses `110888:art15:p2:pt3`. Part requires article, point requires part. */
export function parseAddress(address: string): NormAddress | null {
  const m = ADDRESS_RE.exec(address.trim());
  if (!m) return null;
  const [, id, article, part, point] = m;
  if (part && !article) return null;
  if (point && !part) return null;
  return { arlisId: Number(id), article, part, point };
}

export function formatAddress(a: NormAddress): string {
  let s = String(a.arlisId);
  if (a.article) s += `:art${a.article}`;
  if (a.article && a.part) s += `:p${a.part}`;
  if (a.article && a.part && a.point) s += `:pt${a.point}`;
  return s;
}

/** True when `address` is `scope` itself or lies inside it (e.g. a point of an article). */
export function addressWithin(address: string, scope: string): boolean {
  return address === scope || address.startsWith(scope + ":");
}
