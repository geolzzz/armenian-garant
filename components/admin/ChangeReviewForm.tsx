"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "@/lib/client/account";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import type { Lang } from "@/lib/data/types";

const NAME_KEY = "ag-reviewer-name";
const AREA =
  "w-full rounded-[4px] border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

/** Approve an explained change, or reject it with a reason (step 18). */
export default function ChangeReviewForm({ id }: { id: string; locale: Lang }) {
  const t = useTranslations("AdminChanges");
  const router = useRouter();
  const [name, setName] = useState("");
  // with accounts the decision is recorded under the editor's address
  const account = useAccount();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the account is known only in the browser
    if (account.user) setName(account.user.email);
  }, [account.user]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    setName(localStorage.getItem(NAME_KEY) ?? "");
  }, []);

  async function send(action: "approve" | "reject") {
    if (!name.trim()) return setMessage({ ok: false, text: t("nameRequired") });
    if (action === "reject" && !comment.trim())
      return setMessage({ ok: false, text: t("commentRequired") });
    setBusy(true);
    setMessage(null);
    localStorage.setItem(NAME_KEY, name.trim());
    try {
      const res = await fetch("/api/admin/review-changes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action, reviewer: name.trim(), comment: comment.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { ok: boolean } | null;
      if (!data?.ok) throw new Error();
      setMessage({ ok: true, text: t(`saved_${action}`) });
      router.refresh();
    } catch {
      setMessage({ ok: false, text: t("saveFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="border-fg flex flex-col gap-4 border-t-2 pt-4">
      <h3 className="font-semibold">{t("decision")}</h3>
      <p className="text-muted text-sm">{t("checkHint")}</p>
      <Field label={t("name")} htmlFor="chr-name" className="max-w-xs">
        <Input id="chr-name" value={name}
          readOnly={Boolean(account.user)} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      <Field label={t("comment")} htmlFor="chr-comment">
        <textarea id="chr-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} className={AREA} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => send("approve")}>
          {t("approve")}
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => send("reject")}>
          {t("reject")}
        </Button>
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-[var(--ok)]" : "text-danger text-sm"}>
          {message.text}
        </p>
      )}
    </form>
  );
}
