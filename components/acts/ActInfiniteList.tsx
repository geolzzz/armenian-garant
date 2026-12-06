"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { PAGE_SIZE } from "@/lib/acts-query";
import type { ActListItem, ActListResult } from "@/lib/data/types";
import ActListSkeleton from "../ActListSkeleton";
import ActRow from "../ActRow";
import Button from "../ui/Button";

/**
 * The first page comes from the server; further pages load from /api/acts when the
 * sentinel below the list scrolls into view. The parent re-keys this on filter change.
 */
export default function ActInfiniteList({
  initial,
  total,
  query,
}: {
  initial: ActListItem[];
  total: number;
  /** Canonical filter query string. */
  query: string;
}) {
  const t = useTranslations("Acts");
  const tc = useTranslations("Common");
  const [items, setItems] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const done = items.length >= total;

  const loadMore = useCallback(async () => {
    if (loading || done) return;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(
        `/api/acts?${query}${query ? "&" : ""}offset=${items.length}`,
      );
      if (!res.ok) throw new Error(String(res.status));
      const page = (await res.json()) as ActListResult;
      setItems((prev) => [
        ...prev,
        ...page.items.filter(
          (a) => !prev.some((p) => p.arlis_id === a.arlis_id),
        ),
      ]);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [loading, done, query, items.length]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || done || error) return;
    const io = new IntersectionObserver(
      (entries) => entries[0].isIntersecting && loadMore(),
      {
        rootMargin: "600px",
      },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, done, error]);

  return (
    <div className="flex flex-col">
      <ul className="border-fg flex flex-col border-t-2">
        {items.map((a) => (
          <ActRow key={a.arlis_id} act={a} />
        ))}
      </ul>
      {loading && <ActListSkeleton rows={Math.min(3, total - items.length)} />}
      {error && (
        <div
          role="alert"
          className="text-danger flex items-center gap-3 text-sm"
        >
          {t("loadError")}
          <Button variant="secondary" size="sm" onClick={loadMore}>
            {tc("retry")}
          </Button>
        </div>
      )}
      <div ref={sentinel} aria-hidden />
      {done && items.length > PAGE_SIZE && (
        <p className="text-muted py-4 text-center text-sm">{t("end")}</p>
      )}
    </div>
  );
}
