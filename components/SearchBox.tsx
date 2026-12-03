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
          "bg-surface text-fg placeholder:text-muted w-full rounded-[4px] border",
          "[&::-webkit-search-cancel-button]:hidden",
          lg
            ? "border-fg h-14 border-2 pr-28 pl-12 text-base sm:h-16 sm:pr-36 sm:pl-13 sm:text-lg"
            : "h-9 border-transparent pr-9 pl-9 text-sm",
        )}
      />
      {lg ? (
        <button
          type="submit"
          className="bg-primary text-primary-fg hover:bg-primary-hover absolute top-1.5 right-1.5 bottom-1.5 rounded-[3px] px-4 font-semibold sm:px-7"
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
