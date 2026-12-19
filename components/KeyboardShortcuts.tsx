"use client";

import { useEffect } from "react";

const isTyping = (el: Element | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/**
 * "/" focuses the most prominent search field on the page (the last one marked
 * data-search-input that is visible, so a page's own box wins over the header's).
 * "Esc" leaves a text field. Dialogs close on Esc by themselves.
 */
export default function KeyboardShortcuts() {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isTyping(document.activeElement)
      ) {
        const fields = [
          ...document.querySelectorAll<HTMLElement>("[data-search-input]"),
        ].filter((el) => el.offsetParent !== null);
        const target = fields.at(-1);
        if (target) {
          e.preventDefault();
          target.focus();
          if (target instanceof HTMLInputElement) target.select();
        }
      } else if (e.key === "Escape" && isTyping(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
