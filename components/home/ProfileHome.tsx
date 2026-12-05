"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useBookmarks } from "@/lib/client/bookmarks";
import { useJournal, type JournalDoc } from "@/lib/client/journal";
import {
  PROFILES,
  useChooseProfile,
  useProfile,
  type Profile,
} from "@/lib/client/profile";
import type { ChangeKind } from "@/lib/data/types";
import { entryTitle } from "../titles";
import { cn } from "../ui/cn";

export interface FeedRow {
  kind: ChangeKind;
  /** Already formatted on the server. */
  day: string;
  year: string;
  actId: number;
  title: string;
  article?: string;
  changingAct?: string | null;
  /** One line of the explained change (step 18), when there is one. */
  note?: string | null;
}

export interface ProfileVariant {
  acts: { id: number; title: string; number: string | null }[];
  coming: FeedRow[];
  recent: FeedRow[];
}

const KIND_TONE: Record<ChangeKind, string> = {
  in_force: "border-primary",
  lost_force: "border-accent",
  amended: "border-border",
};

function Feed({ rows, article }: { rows: FeedRow[]; article: string }) {
  const t = useTranslations("Home");
  return (
    <ol>
      {rows.map((r, i) => (
        <li
          key={`${r.actId}-${r.article}-${i}`}
          className="border-border border-b"
        >
          <Link
            href={`/acts/${r.actId}${r.article ? `#art-${r.article}` : ""}`}
            className="group grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-4 py-3"
          >
            <span className="num leading-none">
              <span className="display block text-[22px]">{r.day}</span>
              <span className="text-muted text-xs">{r.year}</span>
            </span>
            <span
              className={cn(
                "flex min-w-0 flex-col gap-0.5 border-l-[3px] pl-3",
                KIND_TONE[r.kind],
              )}
            >
              <span className="text-muted text-[13px]">
                {t(`kind_${r.kind}`)}
                {r.article ? ` · ${article} ${r.article}` : ""}
              </span>
              <span className="group-hover:text-primary leading-snug font-medium group-hover:underline">
                {r.title}
              </span>
              {r.changingAct && (
                <span className="text-muted num text-[13px]">
                  {t("changedBy", {
                    act: r.changingAct.replace(/^[\d.]+,\s*/, ""),
                  })}
                </span>
              )}
              {r.note && (
                <span className="text-[13px] leading-snug">{r.note}</span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

const quick =
  "hover:text-primary flex items-baseline justify-between gap-3 border-b border-border py-2 hover:underline";

/**
 * The home page body for the reader's profile: quick links on the left, the changes that
 * concern them on the right, recently opened documents below. The profile lives in the browser;
 * the server render shows the lawyer's page until the stored choice is read.
 */
export default function ProfileHome({
  variants,
  counts,
  article,
}: {
  variants: Record<Profile, ProfileVariant>;
  counts: Record<ChangeKind, number>;
  article: string;
}) {
  const t = useTranslations("Home");
  const tp = useTranslations("Profile");
  const stored = useProfile();
  const choose = useChooseProfile();
  const profile = stored ?? "lawyer";
  const v = variants[profile];
  const loc = useLocale() as "hy" | "ru" | "en";
  const bookmarks = useBookmarks();
  const opened = useJournal()
    .filter((e): e is JournalDoc => e.kind === "doc")
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-2">
        <div
          role="radiogroup"
          aria-label={tp("homeFor")}
          className="flex flex-wrap items-center gap-x-1 gap-y-2"
        >
          <span className="text-muted mr-2 text-sm">{tp("homeFor")}</span>
          {PROFILES.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={profile === p}
              onClick={() => choose(p)}
              className={cn(
                "rounded-[3px] border px-3 py-1.5 text-sm",
                profile === p
                  ? "border-primary bg-primary text-primary-fg font-semibold"
                  : "border-border hover:border-fg",
              )}
            >
              {tp(p)}
            </button>
          ))}
        </div>
        <p className="text-muted text-sm">
          {stored ? tp(`${profile}Lead`) : tp("pickLead")}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <nav aria-labelledby="quick" className="flex flex-col gap-8">
          <h2 id="quick" className="sr-only">
            {t("quickTitle")}
          </h2>
          <section className="flex flex-col">
            <h3 className="border-fg border-b-2 pb-2 text-lg font-semibold">
              {t("myDocs")}
            </h3>
            {bookmarks.length === 0 ? (
              <p className="text-muted py-2 text-sm">{t("myDocsEmpty")}</p>
            ) : (
              bookmarks.slice(0, 5).map((b) => (
                <Link
                  key={b.id}
                  href={`/acts/${b.id}`}
                  className={quick}
                  lang={entryTitle(b, loc).lang}
                >
                  <span className="line-clamp-2">{entryTitle(b, loc).text}</span>
                  <span className="text-muted num shrink-0 text-xs">
                    {b.number}
                  </span>
                </Link>
              ))
            )}
          </section>
          <section className="flex flex-col">
            <h3 className="border-fg border-b-2 pb-2 text-lg font-semibold">
              {t("mainActs")}
            </h3>
            {v.acts.map((a) => (
              <Link key={a.id} href={`/acts/${a.id}`} className={quick}>
                <span>{a.title}</span>
                <span className="text-muted num shrink-0 text-xs">
                  {a.number}
                </span>
              </Link>
            ))}
          </section>
          <section className="flex flex-col">
            <h3 className="border-fg border-b-2 pb-2 text-lg font-semibold">
              {t("changesTitle")}
            </h3>
            {(["in_force", "lost_force", "amended"] as const).map((k) => (
              <Link key={k} href={`/changes?kind=${k}`} className={quick}>
                <span>{t(`changes_${k}`)}</span>
                <span className="num text-sm font-semibold">{counts[k]}</span>
              </Link>
            ))}
          </section>
          <section className="flex flex-col">
            <h3 className="border-fg border-b-2 pb-2 text-lg font-semibold">
              {t("toolsTitle")}
            </h3>
            <Link href="/ask" className={quick}>
              {t("askTitle")}
            </Link>
            <Link href="/faq" className={quick}>
              {t("faqTitle")}
            </Link>
            <Link href="/check" className={quick}>
              {t("checkTitle")}
            </Link>
            <Link href="/translate" className={quick}>
              {t("translateTitle")}
            </Link>
          </section>
        </nav>

        <section aria-labelledby="for-you" className="flex flex-col gap-8">
          <div className="flex flex-col">
            <div className="border-fg flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-2 pb-2">
              <h2 id="for-you" className="display text-2xl">
                {t("comingTitle")}
              </h2>
              <Link
                href="/changes"
                className="text-primary shrink-0 text-sm hover:underline"
              >
                {t("recentAll")}
              </Link>
            </div>
            {v.coming.length ? (
              <Feed rows={v.coming} article={article} />
            ) : (
              <p className="text-muted py-3 text-sm">{t("comingNone")}</p>
            )}
          </div>
          <div className="flex flex-col">
            <h2 className="border-fg display border-b-2 pb-2 text-2xl">
              {t("recentTitle")}
            </h2>
            <Feed rows={v.recent} article={article} />
          </div>
        </section>
      </div>

      {opened.length > 0 && (
        <section aria-labelledby="opened" className="flex flex-col">
          <div className="border-fg flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-2 pb-2">
            <h2 id="opened" className="display text-2xl">
              {t("openedTitle")}
            </h2>
            <Link
              href="/journal"
              className="text-primary shrink-0 text-sm hover:underline"
            >
              {t("openedAll")}
            </Link>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-10">
            {opened.map((d) => (
              <li key={d.id}>
                <Link href={`/acts/${d.id}`} className={quick} lang={entryTitle(d, loc).lang}>
                  <span className="line-clamp-2">{entryTitle(d, loc).text}</span>
                  <span className="text-muted num shrink-0 text-xs">
                    {d.number}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
