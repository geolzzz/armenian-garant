"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Fired on window when the whole text is in the page (search and the contents listen). */
export const ACT_LOADED = "act:loaded";

/**
 * Fetches the remaining chunks of a long act right after the page shows its beginning, puts them
 * in order, then honours a #norm in the address that pointed further down. Links inside the
 * text are plain anchors: those to other acts are routed on the client.
 */
export default function ActChunks({
  actId,
  count,
}: {
  actId: number;
  count: number;
}) {
  const t = useTranslations("Common");
  const locale = useLocale();
  const router = useRouter();
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const urls = Array.from(
      { length: count - 1 },
      (_, i) => `/api/acts/${actId}/html?chunk=${i + 1}&locale=${locale}`,
    );
    Promise.all(
      urls.map((u) =>
        fetch(u, { signal: ctrl.signal }).then((r) =>
          r.ok ? r.text() : Promise.reject(r.status),
        ),
      ),
    )
      .then((parts) => {
        if (!holder.current) return;
        holder.current.removeAttribute("data-chunks-pending");
        holder.current.innerHTML = parts
          .map((h, i) => `<div data-chunk="${i + 1}">${h}</div>`)
          .join("");
        window.dispatchEvent(new Event(ACT_LOADED));
        const id = decodeURIComponent(location.hash.slice(1));
        const el = id && document.getElementById(id);
        if (
          el &&
          el.closest("[data-chunk]")?.getAttribute("data-chunk") !== "0"
        )
          el.scrollIntoView({ block: "start" });
      })
      .catch((e) => {
        if ((e as Error)?.name !== "AbortError") setFailed(true);
      });
    return () => ctrl.abort();
  }, [actId, count, locale, attempt]);

  // Links to other acts inside the injected HTML go through the router (no full reload).
  useEffect(() => {
    const root = document.getElementById("act-text");
    if (!root) return;
    function onClick(e: MouseEvent) {
      const a = (e.target as HTMLElement).closest("a");
      if (
        !a ||
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        a.target
      )
        return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("/")) return;
      e.preventDefault();
      router.push(href);
    }
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [router]);

  return (
    <>
      <div ref={holder} data-chunks-pending />
      {failed && (
        <p
          role="alert"
          className="border-border text-muted my-6 border-y py-4 font-sans text-sm"
        >
          {t("loadError")}{" "}
          <button
            type="button"
            className="text-primary font-medium underline"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            {t("retry")}
          </button>
        </p>
      )}
    </>
  );
}
