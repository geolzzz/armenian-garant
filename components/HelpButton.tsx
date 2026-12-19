"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { sendFeedback } from "@/lib/client/feedback";

/**
 * Floating "Help": the AI lawyer, editorial answers, and a form to report an error in a text.
 * Text selected on the page when the panel opens goes into the report as the quote.
 */
export default function HelpButton() {
  const t = useTranslations("Feedback");
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "failed">(
    "idle",
  );
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) =>
      !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setQuote((window.getSelection()?.toString() ?? "").trim().slice(0, 2000));
      setState("idle");
    }
    setOpen((o) => !o);
  };

  const submit = async () => {
    setState("sending");
    const ok = await sendFeedback({
      kind: "error",
      message,
      quote: quote || null,
    });
    setState(ok ? "done" : "failed");
    if (ok) setMessage("");
  };

  return (
    <div
      ref={box}
      className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-2 print:hidden"
    >
      {open && (
        <div
          role="dialog"
          aria-labelledby="help-title"
          className="bg-surface border-fg flex max-h-[80vh] w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto rounded-[4px] border p-4 shadow-lg"
        >
          <h2 id="help-title" className="font-semibold">
            {t("helpTitle")}
          </h2>
          <nav className="flex flex-col text-sm">
            <Link
              href="/ask"
              onClick={() => setOpen(false)}
              className="text-primary py-1 hover:underline"
            >
              {t("helpAsk")}
            </Link>
            <Link
              href="/faq"
              onClick={() => setOpen(false)}
              className="text-primary py-1 hover:underline"
            >
              {t("helpFaq")}
            </Link>
          </nav>
          <form
            className="border-border flex flex-col gap-2 border-t pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (message.trim().length >= 3) submit();
            }}
          >
            <h3 className="text-sm font-semibold">{t("errorTitle")}</h3>
            <p className="text-muted text-xs">{t("errorLead")}</p>
            {quote && (
              <blockquote className="border-accent text-muted line-clamp-4 border-l-[3px] pl-2 text-xs">
                {quote}
              </blockquote>
            )}
            <label htmlFor="help-msg" className="sr-only">
              {t("errorMessage")}
            </label>
            <textarea
              id="help-msg"
              rows={4}
              required
              minLength={3}
              maxLength={4000}
              placeholder={t("errorMessage")}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="border-border focus:border-primary rounded-[3px] border bg-transparent px-2 py-1.5 text-sm"
            />
            <p className="text-muted text-xs">{t("errorPrivacy")}</p>
            <button
              type="submit"
              disabled={state === "sending"}
              className="bg-primary text-primary-fg hover:bg-primary-hover self-start rounded-[3px] px-3 py-1.5 text-sm font-medium"
            >
              {t("errorSend")}
            </button>
            {state === "done" && (
              <p className="text-ok text-sm" role="status">
                {t("errorSent")}
              </p>
            )}
            {state === "failed" && (
              <p className="text-danger text-sm" role="alert">
                {t("failed")}
              </p>
            )}
          </form>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        // Keep the selection: a click on the button must not clear what the reader selected.
        onPointerDown={(e) => e.preventDefault()}
        className="bg-band text-band-fg hover:bg-primary inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold shadow-lg"
      >
        <span aria-hidden className="text-base">
          ?
        </span>
        {t("help")}
      </button>
    </div>
  );
}
