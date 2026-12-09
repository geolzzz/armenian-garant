"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "@/lib/client/account";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";

const NAME_KEY = "ag-reviewer-name";
const AREA =
  "w-full rounded-[4px] border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

/** The lawyer's decision on one row of the RA-RF map: keep the corresponding articles, or none. */
export default function RfReviewForm({
  rowKey,
  matches,
  kept,
}: {
  rowKey: string;
  matches: { rf: string; label: string }[];
  kept: string[];
}) {
  const t = useTranslations("AdminRf");
  const router = useRouter();
  const [name, setName] = useState("");
  // with accounts the decision is recorded under the editor's address
  const account = useAccount();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the account is known only in the browser
    if (account.user) setName(account.user.email);
  }, [account.user]);
  const [comment, setComment] = useState("");
  const [keep, setKeep] = useState<string[]>(kept);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    setName(localStorage.getItem(NAME_KEY) ?? "");
  }, []);

  async function send(action: "confirm" | "reject") {
    if (!name.trim()) return setMessage({ ok: false, text: t("nameRequired") });
    if (action === "reject" && !comment.trim())
      return setMessage({ ok: false, text: t("commentRequired") });
    setBusy(true);
    setMessage(null);
    localStorage.setItem(NAME_KEY, name.trim());
    try {
      const res = await fetch("/api/admin/review-rf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key: rowKey,
          action,
          reviewer: name.trim(),
          comment: comment.trim(),
          rf_addresses: keep,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok: boolean;
        action?: "confirm" | "reject";
      } | null;
      if (!data?.ok) throw new Error();
      setMessage({ ok: true, text: t(`saved_${data.action ?? action}`) });
      router.refresh();
    } catch {
      setMessage({ ok: false, text: t("saveFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="border-fg flex flex-col gap-4 border-t-2 pt-4"
    >
      <h3 className="font-semibold">{t("decision")}</h3>
      {matches.length > 0 && (
        <fieldset className="flex flex-col gap-1.5 text-sm">
          <legend className="mb-1 font-medium">{t("keepLegend")}</legend>
          {matches.map((m) => (
            <label key={m.rf} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={keep.includes(m.rf)}
                onChange={(e) =>
                  setKeep((k) =>
                    e.target.checked
                      ? [...k, m.rf]
                      : k.filter((x) => x !== m.rf),
                  )
                }
                className="size-4 accent-[var(--primary)]"
              />
              <span lang="ru">{m.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Field label={t("name")} htmlFor="rfr-name" className="max-w-xs">
        <Input
          id="rfr-name"
          value={name}
          readOnly={Boolean(account.user)}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
      </Field>
      <Field label={t("comment")} htmlFor="rfr-comment">
        <textarea
          id="rfr-comment"
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className={AREA}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {matches.length > 0 && (
          <Button
            type="button"
            disabled={busy || !keep.length}
            onClick={() => send("confirm")}
          >
            {t("confirm")}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => send("reject")}
        >
          {t("reject")}
        </Button>
      </div>
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={
            message.ok ? "text-sm text-[var(--ok)]" : "text-danger text-sm"
          }
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
