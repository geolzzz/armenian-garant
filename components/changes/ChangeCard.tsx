"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useProfile } from "@/lib/client/profile";
import { profileNote } from "@/lib/changes/rank";
import { diffWords, withContext, type DiffPiece } from "@/lib/diff";
import type { ExplainedChange, ExplainedUnit, Lang } from "@/lib/data/types";
import { formatDate } from "../format";
import { cn } from "../ui/cn";

/** "art-180-p1-pt3" from "art180:p1:pt3". */
export function unitAnchor(key: string): string {
  return key
    .split(":")
    .map((x) => x.replace(/^art/, "art-"))
    .join("-");
}

/** "ст. 180, ч. 1, п. 3" in the interface language. */
export function UnitLabel({ unitKey }: { unitKey: string }) {
  const t = useTranslations("Explained");
  const m = unitKey.match(/^art([^:]+)(?::p([^:]+))?(?::pt([^:]+))?/);
  if (!m) return <>{unitKey}</>;
  return (
    <>
      {[
        t("art", { n: m[1] }),
        m[2] && t("part", { n: m[2] }),
        m[3] && t("point", { n: m[3] }),
      ]
        .filter(Boolean)
        .join(", ")}
    </>
  );
}

function Pieces({ pieces, side }: { pieces: DiffPiece[]; side: "old" | "new" }) {
  return (
    <>
      {pieces.map((p, i) =>
        p.op === "gap" ? (
          <span key={i} className="text-muted">
            {" … "}
          </span>
        ) : p.op === "eq" ? (
          <span key={i}>{p.text}</span>
        ) : p.op === "del" && side === "old" ? (
          <del key={i} className="diff-del">
            {p.text}
          </del>
        ) : p.op === "ins" && side === "new" ? (
          <ins key={i} className="diff-ins">
            {p.text}
          </ins>
        ) : null,
      )}
    </>
  );
}

/** Was -> became of one unit, verbatim from the two editions, the difference highlighted. */
function UnitDiff({
  unit,
  card,
  full,
}: {
  unit: ExplainedUnit;
  card: Pick<ExplainedChange, "edition_id" | "old_edition_id">;
  full: boolean;
}) {
  const t = useTranslations("Explained");
  const a = unit.old?.text ?? "";
  const b = unit.new?.text ?? "";
  const pieces = diffWords(a, b);
  const shown = full ? pieces : withContext(pieces, 1, 300);
  const oldKey = unit.old?.address.split(":").slice(1).join(":") ?? unit.key;
  return (
    <div className="border-border flex flex-col gap-2 border-t py-3 first:border-t-0">
      <p className="text-muted num text-xs font-medium">
        <UnitLabel unitKey={unit.key} />
        <span className="ml-2 font-normal">{t(`change_${unit.change}`)}</span>
        {unit.class === "technical" && (
          <span className="ml-2 font-normal">{t("technicalUnit")}</span>
        )}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Link
            href={`/acts/${card.old_edition_id}#${unitAnchor(oldKey)}`}
            className="text-muted text-[11px] hover:underline"
          >
            {t("was")}
          </Link>
          <p lang="hy" className="font-serif text-[14px] leading-relaxed">
            {unit.old ? <Pieces pieces={shown} side="old" /> : <span className="text-muted">—</span>}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <Link
            href={`/acts/${card.edition_id}#${unitAnchor(unit.key)}`}
            className="text-muted text-[11px] hover:underline"
          >
            {t("became")}
          </Link>
          <p lang="hy" className="font-serif text-[14px] leading-relaxed">
            {unit.new ? <Pieces pieces={shown} side="new" /> : <span className="text-muted">—</span>}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Step 18. A change of one article explained: what changed, who it concerns (the user's profile
 * first), what to do, from when, the transitional provisions, and was -> became verbatim.
 */
export default function ChangeCard({
  card,
  showAct = false,
  headingLevel = 3,
}: {
  card: ExplainedChange;
  showAct?: boolean;
  headingLevel?: 2 | 3 | 4;
}) {
  const t = useTranslations("Explained");
  const tp = useTranslations("ChangeProfile");
  const locale = useLocale() as Lang;
  const profile = useProfile();
  const H = `h${headingLevel}` as "h2" | "h3" | "h4";
  const note = profileNote(card.by_profile, card.who, profile);
  const reviewed = card.review?.action === "approve";
  const substantive = card.units.filter((u) => u.class !== "technical");
  const technical = card.units.filter((u) => u.class === "technical");
  const changing = card.changing_acts.map((a) => a.label).filter(Boolean);

  return (
    <article className="flex flex-col gap-3">
      <header className="flex flex-col gap-1">
        <H className="text-[16px] leading-snug font-bold">
          <Link
            href={`/acts/${card.edition_id}#${unitAnchor(`art${card.article}`)}`}
            className="hover:underline"
          >
            {showAct && <span className="font-medium">{t(`code_${card.code ?? "other"}`)}, </span>}
            {t("art", { n: card.article })}.{" "}
            <span lang="hy" className="font-medium">
              {card.article_title}
            </span>
          </Link>
        </H>
        <p className="text-muted num text-xs">
          {t("from", { date: formatDate(locale, card.date) })}
          {changing.length > 0 && <> · {t("by", { acts: changing.join("; ") })}</>}
        </p>
      </header>

      {card.what_changed ? (
        <>
          <p className="text-[15px] leading-relaxed">{card.what_changed[locale]}</p>
          {note && (
            <p className="border-primary bg-primary-soft border-l-4 px-3 py-2 text-sm">
              <span className="font-semibold">{t("forYou", { profile: tp(note.profile) })}</span>{" "}
              {note.note[locale]}
            </p>
          )}
          {!!card.who?.length && (
            <div className="flex flex-col gap-1">
              <p className="text-muted text-xs font-medium">{t("who")}</p>
              <ul className="flex flex-wrap gap-1.5 text-xs">
                {card.who.map((w) => (
                  <li
                    key={w.profile}
                    className={cn(
                      "border px-2 py-0.5",
                      w.importance === "high"
                        ? "border-danger text-danger font-semibold"
                        : w.importance === "medium"
                          ? "border-fg"
                          : "border-border text-muted",
                    )}
                  >
                    {tp(w.profile)} · {t(`importance_${w.importance}`)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!!card.actions?.length && (
            <div className="flex flex-col gap-1">
              <p className="text-muted text-xs font-medium">{t("actions")}</p>
              <ul className="ml-5 list-disc text-sm leading-relaxed">
                {card.actions.map((a, i) => (
                  <li key={i}>{a[locale]}</li>
                ))}
              </ul>
            </div>
          )}
          {!!card.transitional?.length && (
            <div className="flex flex-col gap-1">
              <p className="text-muted text-xs font-medium">{t("transitional")}</p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {card.transitional.map((x) => (
                  <li key={x.address + x.quote}>
                    <q lang="hy" className="font-serif">
                      {x.quote}
                    </q>{" "}
                    <span className="text-muted num text-xs">
                      ({x.act ? `${x.act}, ` : ""}
                      <UnitLabel unitKey={x.address.split(":").slice(1).join(":")} />)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="text-muted text-sm">{t("noExplanation")}</p>
      )}

      <details className="group" open={!card.what_changed}>
        <summary className="text-primary cursor-pointer text-sm font-medium">
          {t("wasBecame", { count: card.units.length })}
        </summary>
        <div className="mt-1">
          {[...substantive, ...technical].map((u) => (
            <UnitDiff key={u.key} unit={u} card={card} full={card.units.length === 1} />
          ))}
        </div>
      </details>

      <p className="text-muted text-xs">
        {card.what_changed
          ? reviewed
            ? t("reviewed", { name: card.review!.reviewer })
            : t("unreviewed")
          : t("verbatimOnly")}
        {card.what_changed && card.claims?.verdict === "yes" && ` ${t("claimsChecked")}`}
      </p>
    </article>
  );
}
