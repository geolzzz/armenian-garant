"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "@/lib/client/account";
import { isReviewStatus, type ReviewStatus } from "@/components/badges";
import Button from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";

type Lang = "hy" | "ru" | "en";
type Texts = Partial<Record<Lang, string>>;

const NAME_KEY = "ag-reviewer-name";
const AREA =
  "w-full rounded-[4px] border border-border-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg " +
  "placeholder:text-muted focus-visible:border-primary";

/**
 * The lawyer's decision on one answer (step 12.3): approve as is, correct the texts in one
 * language and approve, or reject with a reason. The name is kept in this browser only.
 */
export default function ReviewForm({
  id,
  locale,
  short,
  full,
}: {
  id: string;
  locale: Lang;
  short: Texts;
  full: Texts;
}) {
  const t = useTranslations("Admin");
  const ts = useTranslations("Status");
  const router = useRouter();
  const [name, setName] = useState("");
  // with accounts the decision is recorded under the editor's address
  const account = useAccount();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the account is known only in the browser
    if (account.user) setName(account.user.email);
  }, [account.user]);
  const [comment, setComment] = useState("");
  const [lang, setLang] = useState<Lang>(locale);
  const [editShort, setEditShort] = useState(short[locale] ?? "");
  const [editFull, setEditFull] = useState(full[locale] ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    setName(localStorage.getItem(NAME_KEY) ?? "");
  }, []);

  const pickLang = (l: Lang) => {
    setLang(l);
    setEditShort(short[l] ?? "");
    setEditFull(full[l] ?? "");
  };

  async function send(action: "approve" | "fix" | "reject") {
    if (!name.trim()) return setMessage({ ok: false, text: t("nameRequired") });
    if (action === "reject" && !comment.trim())
      return setMessage({ ok: false, text: t("rejectNeedsComment") });
    localStorage.setItem(NAME_KEY, name.trim());
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id,
          action,
          reviewer: name,
          comment,
          ...(action === "fix"
            ? { lang, short: editShort, full: editFull }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        status?: string;
      } | null;
      if (!res.ok || !data?.ok) throw new Error();
      setMessage({
        ok: true,
        text: t("saved", {
          status: isReviewStatus(String(data.status))
            ? ts(data.status as ReviewStatus)
            : String(data.status),
        }),
      });
      setComment("");
      setEditing(false);
      router.refresh();
    } catch {
      setMessage({ ok: false, text: t("failed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="border-fg flex flex-col gap-4 border-t-2 pt-4"
      onSubmit={(e) => e.preventDefault()}
    >
      <h2 className="font-semibold">{t("decision")}</h2>
      <Field label={t("yourName")} htmlFor="rv-name" className="max-w-xs">
        <Input
          id="rv-name"
          value={name}
          readOnly={Boolean(account.user)}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t("comment")} htmlFor="rv-comment">
        <textarea
          id="rv-comment"
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          aria-describedby="rv-comment-hint"
          className={AREA}
        />
        <p id="rv-comment-hint" className="text-muted text-xs">
          {t("commentHint")}
        </p>
      </Field>

      {editing && (
        <div className="bg-surface-2 flex flex-col gap-3 rounded-[4px] p-3">
          <Field label={t("editLang")} htmlFor="rv-lang" className="max-w-[10rem]">
            <Select
              id="rv-lang"
              value={lang}
              onChange={(e) => pickLang(e.target.value as Lang)}
            >
              <option value="hy">Հայերեն</option>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </Select>
          </Field>
          <Field label={t("short")} htmlFor="rv-short">
            <textarea
              id="rv-short"
              rows={3}
              lang={lang}
              value={editShort}
              onChange={(e) => setEditShort(e.target.value)}
              className={AREA}
            />
          </Field>
          <Field label={t("full")} htmlFor="rv-full">
            <textarea
              id="rv-full"
              rows={10}
              lang={lang}
              value={editFull}
              onChange={(e) => setEditFull(e.target.value)}
              className={AREA}
            />
          </Field>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => send("approve")}>
          {t("approve")}
        </Button>
        {editing ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => send("fix")}
          >
            {t("fix")}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            {t("fix")}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={() => send("reject")}>
          {t("reject")}
        </Button>
      </div>
      {message && (
        <p
          role="status"
          className={message.ok ? "text-ok text-sm" : "text-danger text-sm"}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
