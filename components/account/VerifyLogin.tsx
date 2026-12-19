"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import Button, { buttonClass } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";

/** The page a login link opens: the token is in the URL fragment; the button spends it. */
export default function VerifyLogin() {
  const t = useTranslations("Account");
  const locale = useLocale();
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "busy" | "expired">("ready");

  useEffect(() => {
    const tk = window.location.hash.slice(1);
    // keep the token out of the history and of anything that reads the address later
    history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the fragment exists only in the browser
    if (tk) setToken(tk);
    else setState("expired");
  }, []);

  async function login() {
    setState("busy");
    try {
      const r = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return setState("expired");
      // a full load, so the account's stores are synced from the start
      window.location.assign(body.next ?? `/${locale}/journal`);
    } catch {
      setState("expired");
    }
  }

  if (state === "expired")
    return (
      <div className="flex flex-col items-start gap-4">
        <p role="alert">{t("verifyExpired")}</p>
        <Link href="/login" className={buttonClass("secondary")}>
          {t("verifyAgain")}
        </Link>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-4">
      <p>{t("verifyLead")}</p>
      <Button onClick={login} disabled={!token || state === "busy"}>
        {t("verifyButton")}
      </Button>
    </div>
  );
}
