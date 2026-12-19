"use client";

import { useEffect } from "react";

/**
 * Lands on the norm named in the address (#art-15-p2). The act streams in after the browser has
 * already tried the fragment, so the browser alone would leave the page at the top.
 * Targets in later chunks are handled by ActChunks once they arrive.
 */
export default function HashLand() {
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    const el = id && document.getElementById(id);
    if (el && el.getBoundingClientRect().top > innerHeight)
      el.scrollIntoView({ block: "start" });
    else if (el && window.scrollY === 0) el.scrollIntoView({ block: "start" });
  }, []);
  return null;
}
