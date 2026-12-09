"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useAccount } from "@/lib/client/account";

export default function LoginForm({ next, minutes }: { next?: string; minutes: number }) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const account = useAccount();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "email" | "limit" | "failed" | "unavailable">("idle");

  if (!account.loading && !account.enabled) return <p className="text-muted">{t("unavailable")}</p>;
  if (account.user)
    return <p>{t("signedInAs", { email: account.user.email })}</p>;
  if (state === "sent")
    return (
      <p role="status" className="border-border bg-surface rounded-[4px] border p-4">
        {t("sent", { email, minutes })}
      </p>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      const r = await fetch("/api/auth/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, locale, next }),
      });
      const body = await r.json().catch(() => ({}));
      setState(
        r.ok ? "sent" : body.error === "email" ? "email" : body.error === "limit" ? "limit" : body.error === "unavailable" ? "unavailable" : "failed",
      );
    } catch {
      setState("failed");
    }
  }

  const error =
    state === "email" ? t("errorEmail") : state === "limit" ? t("errorLimit") : state === "unavailable" ? t("unavailable") : state === "failed" ? t("errorFailed") : null;
  return (
    <form onSubmit={submit} className="flex max-w-md flex-col gap-4">
      <Field label={t("emailLabel")} htmlFor="login-email">
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={state === "email"}
          aria-describedby={error ? "login-error" : undefined}
        />
      </Field>
      {error && (
        <p id="login-error" role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <Button type="submit" disabled={state === "sending" || !email.trim()} className="self-start">
        {t("send")}
      </Button>
    </form>
  );
}
