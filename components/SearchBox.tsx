"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import Kbd from "./ui/Kbd";
import { cn } from "./ui/cn";
import { SearchIcon } from "./ui/icons";

/** Search field that opens /search?q=… without a page reload. */
export default function SearchBox({
  size = "md",
  defaultValue = "",
  autoFocus = false,
  className,
}: {
  size?: "md" | "lg";
  defaultValue?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const t = useTranslations("SearchBox");
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const lg = size === "lg";

  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t("label")}
      </label>
      <SearchIcon
        className={cn(
          "text-muted pointer-events-none absolute top-1/2 -translate-y-1/2",
          lg ? "left-4 size-6" : "left-3 size-[18px]",
        )}
      />
      <input
        id={id}
        type="search"
        data-search-input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={lg ? t("placeholder") : t("placeholderShort")}
        aria-keyshortcuts="/"
        enterKeyHint="search"
        className={cn(
          "border-border-strong bg-surface text-fg placeholder:text-muted focus-visible:border-primary w-full rounded-xl border",
          "[&::-webkit-search-cancel-button]:hidden",
          lg
            ? "shadow-card h-14 pr-32 pl-13 text-base sm:h-16 sm:text-lg"
            : "h-10 pr-10 pl-10 text-sm",
        )}
      />
      {lg ? (
        <button
          type="submit"
          className="bg-primary text-primary-fg hover:bg-primary-hover absolute top-2 right-2 bottom-2 rounded-lg px-4 font-medium sm:px-6"
        >
          {t("submit")}
        </button>
      ) : (
        <span
          className="absolute top-1/2 right-3 hidden -translate-y-1/2 sm:block"
          title={t("hotkey")}
        >
          <Kbd>/</Kbd>
        </span>
      )}
    </form>
  );
}
