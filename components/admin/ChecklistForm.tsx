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

/** The lawyer approves a checklist (optionally without some items) or rejects it with a reason. */
export default function ChecklistForm({
  type,
  items,
}: {
  type: string;
  items: { id: string; text: string }[];
}) {
  const t = useTranslations("AdminChecklists");
  const router = useRouter();
  const [name, setName] = useState("");
  // with accounts the decision is recorded under the editor's address
  const account = useAccount();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the account is known only in the browser
    if (account.user) setName(account.user.email);
  }, [account.user]);
  const [comment, setComment] = useState("");
  const [remove, setRemove] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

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
      const res = await fetch("/api/admin/checklists", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          action,
          reviewer: name.trim(),
          comment: comment.trim(),
          remove,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok: boolean;
      } | null;
      if (!data?.ok) throw new Error();
      setMessage({ ok: true, text: t(`saved_${action}`) });
      setRemove([]);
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
      <details className="text-sm">
        <summary className="cursor-pointer">
          {t("removeLegend", { n: remove.length })}
        </summary>
        <fieldset className="mt-2 flex flex-col gap-1.5">
          <legend className="sr-only">
            {t("removeLegend", { n: remove.length })}
          </legend>
          {items.map((i) => (
            <label key={i.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={remove.includes(i.id)}
                onChange={(e) =>
                  setRemove((r) =>
                    e.target.checked
                      ? [...r, i.id]
                      : r.filter((x) => x !== i.id),
                  )
                }
                className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
              />
              <span>
                <code className="text-muted num text-xs">{i.id}</code> {i.text}
              </span>
            </label>
          ))}
        </fieldset>
      </details>
      <Field label={t("name")} htmlFor="cl-name" className="max-w-xs">
        <Input
          id="cl-name"
          value={name}
          readOnly={Boolean(account.user)}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
      </Field>
      <Field label={t("comment")} htmlFor="cl-comment">
        <textarea
          id="cl-comment"
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className={AREA}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => send("approve")}>
          {remove.length
            ? t("approveWithout", { n: remove.length })
            : t("approve")}
        </Button>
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
