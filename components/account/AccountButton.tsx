"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { logout, useAccount } from "@/lib/client/account";
import { cn } from "../ui/cn";

const ICON = <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" />;

/** Header: "Log in" when logged out; the account menu when logged in. Hidden when login is off. */
export default function AccountButton() {
  const t = useTranslations("Account");
  const account = useAccount();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (account.loading || !account.enabled) return null;
  const iconCls = "text-band-muted hover:text-band-fg inline-flex size-10 items-center justify-center";
  const svg = (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {ICON}
    </svg>
  );
  if (!account.user)
    return (
      <Link
        href={{ pathname: "/login", query: pathname.startsWith("/login") ? {} : { next: pathname } }}
        className={iconCls}
        aria-label={t("login")}
        title={t("login")}
      >
        {svg}
      </Link>
    );

  const u = account.user;
  const role = u.role === "admin" ? t("roleAdmin") : u.role === "editor" ? t("roleEditor") : t("roleUser");
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t("account")}
        title={u.email}
        onClick={() => setOpen((o) => !o)}
        className={cn(iconCls, "text-band-fg", open && "bg-white/10")}
      >
        {svg}
      </button>
      {open && (
        <div className="bg-surface text-fg border-fg absolute top-12 right-0 z-40 w-72 rounded-[4px] border p-2 shadow-lg">
          <div className="border-border mb-1 border-b px-2 pb-2">
            <p className="truncate text-sm font-semibold">{u.email}</p>
            <p className="text-muted text-xs">{role}</p>
          </div>
          {account.syncFailed && <p className="text-danger px-2 py-1 text-xs">{t("syncFailed")}</p>}
          {(u.role === "editor" || u.role === "admin") && (
            <Link href="/admin/review" onClick={() => setOpen(false)} className="hover:bg-surface-2 block rounded-[3px] px-2 py-1.5 text-[13px]">
              {t("review")}
            </Link>
          )}
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
            }}
            className="hover:bg-surface-2 block w-full rounded-[3px] px-2 py-1.5 text-left text-[13px]"
          >
            {t("logout")}
          </button>
        </div>
      )}
    </div>
  );
}
