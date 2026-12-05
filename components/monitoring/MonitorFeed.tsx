"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { normShort } from "@/lib/cite";
import { useFollows } from "@/lib/client/follows";
import {
  followsAny,
  matchOf,
  type Lang,
  type MonitorItem,
} from "@/lib/monitoring/match";
import { summaryPieces } from "@/lib/monitoring/summary";
import { formatDate } from "../format";
import { cn } from "../ui/cn";
import FollowButton from "./FollowButton";

/** A change as the page shows it: the act's title in the reader's language and its links. */
export type FeedRow = MonitorItem & {
  label: string;
  href: string;
  compareHref?: string;
};

const MAX_ARTICLES = 12;

function Summary({ text, lang }: { text: string; lang: Lang }) {
  return (
    <>
      {summaryPieces(text).map((p, i) =>
        typeof p === "string" ? (
          <span key={i}>{p}</span>
        ) : (
          <Link
            key={i}
            href={`/acts/${p.actId}#art-${p.article}`}
            className="text-primary num hover:underline"
          >
            {p.label === "number"
              ? p.article
              : normShort({ article: p.article }, lang)}
          </Link>
        ),
      )}
    </>
  );
}

function Row({ it, spheres }: { it: FeedRow; spheres: Map<string, string> }) {
  const t = useTranslations("Monitor");
  const tp = useTranslations("Practice");
  const lang = useLocale() as Lang;
  const follows = useFollows();
  const why = matchOf(it, follows);
  const summary = it.summary?.[lang] ?? null;
  const arts = it.articles ?? [];
  return (
    <li className="border-border grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 border-b py-3">
      <span className="num display text-lg leading-tight">
        {formatDate(lang, it.date)}
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <span
            className={cn(
              "font-semibold",
              it.kind === "decision" ? "text-muted" : "text-changed",
            )}
          >
            {t(`kind_${it.kind}`)}
            {it.kind === "decision" && it.court
              ? ` · ${tp(`court_${it.court as "cassation" | "constitutional"}`)}`
              : ""}
          </span>
          {it.urgent && (
            <span className="bg-danger-soft text-danger px-1.5 font-semibold">
              {t("urgent")}
            </span>
          )}
          {why && (
            <span className="text-primary">
              {t(`matched_${why.by}`, {
                name: spheres.get(why.value) ?? why.value,
              })}
            </span>
          )}
        </p>
        <Link
          href={it.href}
          className="hover:text-primary font-medium hover:underline"
        >
          {it.label}
        </Link>
        {summary && (
          <p className="max-w-[70ch] text-[15px] leading-relaxed">
            <Summary text={summary} lang={lang} />
          </p>
        )}
        {it.summary_ai && (
          <p className="text-muted text-xs">{t("summaryAi")}</p>
        )}
        {it.changing_acts &&
          it.changing_acts.length > 0 &&
          it.kind !== "decision" && (
            <p className="text-muted num text-[13px]">
              {t("changedBy", {
                acts: it.changing_acts
                  .map((a) => a.replace(/^[\d.]+,\s*/, ""))
                  .join(", "),
              })}
            </p>
          )}
        {arts.length > 0 && it.kind !== "decision" && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            <span className="text-muted">{t("articles")}:</span>
            {arts.slice(0, MAX_ARTICLES).map((a) => (
              <Link
                key={a.number}
                href={`/acts/${it.act_id}#art-${a.number}`}
                className="text-primary num hover:underline"
              >
                {a.number}
              </Link>
            ))}
            {arts.length > MAX_ARTICLES && (
              <span className="text-muted">
                {t("more", { n: arts.length - MAX_ARTICLES })}
              </span>
            )}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          {it.spheres.map((s) => (
            <Link
              key={s}
              href={`/changes?view=monitor&sphere=${s}`}
              scroll={false}
              className="text-muted hover:text-fg"
            >
              {spheres.get(s) ?? s}
            </Link>
          ))}
          {it.compareHref && (
            <Link
              href={it.compareHref}
              className="text-primary hover:underline"
            >
              {t("compare")}
            </Link>
          )}
          {it.base_id != null && it.kind !== "decision" && (
            <FollowButton kind="acts" value={it.base_id} name={it.label} />
          )}
        </div>
      </div>
    </li>
  );
}

/** The monitoring feed with the "my subscriptions only" switch (subscriptions live in the browser). */
export default function MonitorFeed({
  rows,
  spheres,
}: {
  rows: FeedRow[];
  spheres: [string, string][];
}) {
  const t = useTranslations("Monitor");
  const follows = useFollows();
  const [mine, setMine] = useState(false);
  const names = new Map(spheres);
  const matched = rows.filter((r) => matchOf(r, follows));
  const shown = mine ? matched : rows;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={mine}
            onChange={(e) => setMine(e.target.checked)}
            disabled={!followsAny(follows)}
          />
          {t("mine")}
        </label>
        {followsAny(follows) ? (
          <span className="text-muted num">
            {t("mineCount", { n: matched.length })}
          </span>
        ) : (
          <span className="text-muted">{t("noFollows")}</span>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="py-4">{mine ? t("noneMine") : t("none")}</p>
      ) : (
        <ol>
          {shown.map((r) => (
            <Row key={r.id} it={r} spheres={names} />
          ))}
        </ol>
      )}
    </div>
  );
}
