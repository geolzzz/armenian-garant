"use client";

import { useEffect } from "react";

/**
 * Side-by-side view: a click on an article marks its row (the original and the translation
 * together) and puts it in the address; a row named in the address is marked on arrival.
 */
export default function ParallelSync() {
  useEffect(() => {
    let current: Element | null = null;
    function mark(row: Element | null) {
      current?.removeAttribute("data-active");
      current = row;
      row?.setAttribute("data-active", "");
    }
    function fromHash() {
      const id = decodeURIComponent(location.hash.slice(1));
      const row = id ? document.getElementById(id) : null;
      if (row?.hasAttribute("data-row")) {
        mark(row);
        row.scrollIntoView({ block: "start" });
      }
    }
    function onClick(e: MouseEvent) {
      const target = e.target as Element;
      if (target.closest("a, button")) return;
      if (window.getSelection()?.toString()) return;
      const row = target.closest("[data-row]");
      if (!row) return;
      mark(row);
      history.replaceState(null, "", `#${row.id}`);
    }
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", onClick);
    };
  }, []);
  return null;
}
