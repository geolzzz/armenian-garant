"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui/cn";
import { CloseIcon, MenuIcon } from "./ui/icons";

/** Phone navigation in a native <dialog>: focus trap and Esc-to-close come from the browser. */
export default function MobileMenu({
  links,
  children,
}: {
  links: { href: string; label: string }[];
  children?: React.ReactNode;
}) {
  const t = useTranslations("Nav");
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  // Close after navigating.
  useEffect(() => {
    ref.current?.close();
  }, [pathname]);

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        aria-label={t("menu")}
        className="hover:bg-surface-2 inline-flex size-10 items-center justify-center rounded-lg md:hidden"
      >
        <MenuIcon />
      </button>
      <dialog
        ref={ref}
        aria-label={t("menu")}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="bg-surface text-fg m-0 ml-auto h-dvh max-h-none w-[min(20rem,85vw)] max-w-none p-0 backdrop:bg-black/40"
      >
        <div className="flex h-full flex-col gap-2 p-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label={t("closeMenu")}
              className="hover:bg-surface-2 inline-flex size-10 items-center justify-center rounded-lg"
            >
              <CloseIcon />
            </button>
          </div>
          <nav aria-label={t("main")} className="flex flex-col">
            {links.map((l) => {
              const active =
                l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3 py-3 text-base",
                    active
                      ? "bg-primary-soft text-primary font-semibold"
                      : "hover:bg-surface-2",
                  )}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
          <div className="border-border mt-auto border-t pt-4">{children}</div>
        </div>
      </dialog>
    </>
  );
}
