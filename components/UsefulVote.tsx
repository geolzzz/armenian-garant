"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { sendFeedback } from "@/lib/client/feedback";
import { useStore, writeStore } from "@/lib/client/local-store";
import { cn } from "./ui/cn";

const EMPTY: Record<string, boolean> = {};

/** "Useful? 👍 / 👎" with an optional comment, under a document or an answer. */
export default function UsefulVote({
  target,
  className,
}: {
  target: string;
  className?: string;
}) {
  const t = useTranslations("Feedback");
  const votes = useStore("votes", EMPTY);
  const voted = target in votes ? votes[target] : null;
  const [comment, setComment] = useState("");
  const [state, setState] = useState<
    "idle" | "open" | "sending" | "done" | "failed"
  >("idle");

  const vote = async (v: boolean) => {
    writeStore("votes", { ...votes, [target]: v });
    setState("open");
    if (!(await sendFeedback({ kind: "useful", target, vote: v })))
      setState("failed");
  };
  const send = async () => {
    setState("sending");
    const ok = await sendFeedback({
      kind: "useful",
      target,
      vote: voted,
      message: comment,
    });
    setState(ok ? "done" : "failed");
  };

  return (
    <div className={cn("flex flex-col gap-2 text-sm", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">{t("useful")}</span>
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={voted === v}
            onClick={() => vote(v)}
            className={cn(
              "border-border hover:border-fg inline-flex h-8 items-center gap-1.5 rounded-[3px] border px-2.5",
              voted === v && "border-primary bg-primary-soft",
            )}
          >
            <span aria-hidden>{v ? "👍" : "👎"}</span>
            {v ? t("yes") : t("no")}
          </button>
        ))}
        {(state === "done" || (voted !== null && state === "idle")) && (
          <span className="text-muted">{t("thanks")}</span>
        )}
        {state === "failed" && (
          <span className="text-danger">{t("failed")}</span>
        )}
      </div>
      {(state === "open" || state === "sending") && (
        <form
          className="flex max-w-xl flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (comment.trim()) send();
            else setState("done");
          }}
        >
          <label className="text-muted text-xs" htmlFor={`uv-${target}`}>
            {voted ? t("commentYes") : t("commentNo")}
          </label>
          <textarea
            id={`uv-${target}`}
            rows={2}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className="border-border focus:border-primary rounded-[3px] border bg-transparent px-2 py-1.5"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={state === "sending"}
              className="bg-primary text-primary-fg hover:bg-primary-hover rounded-[3px] px-3 py-1.5 font-medium"
            >
              {comment.trim() ? t("send") : t("skip")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
