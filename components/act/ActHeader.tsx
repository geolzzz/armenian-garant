import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Act, ActListItem, Lang } from "@/lib/data/types";
import { ActStatusBadge, TranslationBadge } from "../badges";
import { displayCase, localTitle, type TitleSet } from "../titles";
import { formatDate } from "../format";
import { cn } from "../ui/cn";
import { ExternalIcon } from "../ui/icons";
import AskPanel from "../ask/AskPanel";
import ActActions from "./ActActions";

const LANGS: Lang[] = ["hy", "ru", "en"];

/** The requisites of an act as [label, value] rows (the "About" tab). */
function useRequisites(act: Act): [string, string][] {
  const t = useTranslations();
  const locale = useLocale();
  const d = (iso?: string | null) => formatDate(locale, iso);
  const ev = act.edition_valid;
  const newest = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => b.date!.localeCompare(a.date!))[0];
  const typeLabel = t.has(`ActType.${act.type}` as never)
    ? t(`ActType.${act.type}` as never)
    : act.type;
  const organ = act.organs?.enacted_by;
  const meta: [string, string][] = [];
  meta.push([
    t("Acts.type"),
    [typeLabel, act.number].filter(Boolean).join(", "),
  ]);
  if (organ)
    meta.push([
      t("Acts.organ"),
      t.has(`Organ.${organ}` as never) ? t(`Organ.${organ}` as never) : organ,
    ]);
  if (act.dates.adopted) meta.push([t("Act.adopted"), d(act.dates.adopted)]);
  if (act.dates.signed) meta.push([t("Act.signed"), d(act.dates.signed)]);
  if (act.dates.in_force) meta.push([t("Act.inForce"), d(act.dates.in_force)]);
  if (act.dates.lost_force)
    meta.push([t("Act.lostForce"), d(act.dates.lost_force)]);
  if (ev?.from)
    meta.push([
      t("Act.edition"),
      ev.to
        ? t("Act.editionRange", { from: d(ev.from), to: d(ev.to) })
        : t("Act.editionFrom", { from: d(ev.from) }),
    ]);
  if (newest)
    meta.push([
      t("Act.lastChange"),
      [
        d(newest.date),
        newest.changing_act?.replace(/^[\d.]+,\s*/, "").replace(/,$/, ""),
      ]
        .filter(Boolean)
        .join(", "),
    ]);
  if (act.publication) meta.push([t("Act.publication"), act.publication]);
  return meta;
}

/** Requisites as a ruled two-column register, with the source of the text. */
export function ActRequisites({ act }: { act: Act }) {
  const t = useTranslations();
  const locale = useLocale();
  const meta = useRequisites(act);
  return (
    <div className="flex flex-col gap-3">
      <dl className="border-fg num border-t-2 text-sm">
        {meta.map(([k, v]) => (
          <div
            key={k}
            className="border-border grid grid-cols-[9rem_minmax(0,1fr)] gap-4 border-b py-2 sm:grid-cols-[12rem_minmax(0,1fr)]"
          >
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 text-sm">
        <a
          href={act.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
        >
          {t("Act.openSource")} <ExternalIcon className="size-4" />
        </a>
        <p className="text-muted text-[13px]">
          {act.data_source} ·{" "}
          {t("Act.fetched", {
            date: formatDate(locale, act.fetched_at.slice(0, 10)),
          })}
        </p>
      </div>
    </div>
  );
}

export type ActTab = "document" | "about" | "brief";

/** Document card head: title, the edition in force, actions, languages and the tabs. */
export default function ActHeader({
  act,
  versions,
  aiLangs = [],
  tab,
  compare,
  titles,
}: {
  act: Act;
  /** The act's titles in three languages (fix-review-01, B1). */
  titles?: TitleSet | null;
  /** The Armenian act and its translations present in the working set, by language. */
  versions: Partial<Record<Lang, ActListItem>>;
  /** Languages with an AI translation (shown where there is no official one). */
  aiLangs?: Lang[];
  tab: ActTab;
  /** Links to the comparison with the previous and the next stored edition. */
  compare?: { prev?: string; next?: string };
}) {
  const t = useTranslations();
  const locale = useLocale() as Lang;
  // An Armenian act is titled in the interface language when a translation exists, with the
  // Armenian title as a subtitle; a translation document keeps its own title.
  const heading =
    act.lang === "hy"
      ? localTitle({ ...titles, hy: act.title }, locale)
      : {
          text: displayCase(act.title, act.lang),
          lang: act.lang,
          untranslated: false,
          ai: false,
          original: undefined,
        };
  const d = (iso?: string | null) => formatDate(locale, iso);
  const ev = act.edition_valid;
  const tabs: [ActTab, string][] = [
    ["document", t("Act.tabDocument")],
    ["about", t("Act.tabAbout")],
    ["brief", t("Act.tabBrief")],
  ];

  return (
    <header className="flex flex-col gap-4">
      <nav aria-label="breadcrumb" className="text-muted text-sm">
        <Link
          href="/acts"
          className="hover:text-fg underline-offset-4 hover:underline"
        >
          {t("Nav.acts")}
        </Link>
        <span aria-hidden className="mx-2">
          /
        </span>
        <span className="num">{act.number || act.arlis_id}</span>
      </nav>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ActStatusBadge status={act.status} />
          {act.lang !== "hy" && (
            <TranslationBadge
              official={act.translation_official}
              outdated={act.translation_outdated}
            />
          )}
        </div>
        <h1
          lang={heading.lang}
          className="display max-w-[30ch] text-[28px] text-balance sm:text-[40px]"
        >
          {heading.text}
        </h1>
        {(heading.original || heading.untranslated || heading.ai) && (
          <p className="text-muted -mt-1 flex flex-wrap items-baseline gap-x-3 text-sm">
            {heading.original && <span lang="hy">{heading.original}</span>}
            {heading.ai && <span className="text-xs">{t("Act.titleAi")}</span>}
            {heading.untranslated && (
              <span className="text-xs" data-untranslated>
                {t("Act.titleNoTranslation")}
              </span>
            )}
          </p>
        )}
        {act.historic && (
          <p
            role="note"
            className="plaque border-warn bg-warn-soft flex flex-wrap items-baseline gap-x-3 gap-y-1 border-l-4 px-3 py-2 text-sm"
          >
            <span className="font-semibold">{t("Act.historicTitle")}</span>
            {act.historic.changing_act && (
              <span className="num">
                {t("Act.historicBy", {
                  act: act.historic.changing_act.replace(/,$/, ""),
                })}
              </span>
            )}
            <Link
              href={`/acts/${act.historic.current_id}`}
              className="text-primary font-medium hover:underline"
            >
              {t("Act.historicGoCurrent")}
            </Link>
          </p>
        )}
        <p className="num text-sm">
          <span className="font-medium">
            {act.historic && !ev?.from && act.historic.date
              ? t("Act.editionByDate", { date: d(act.historic.date) })
              : ev?.from
                ? ev.to
                  ? t("Act.editionLineRange", {
                      from: d(ev.from),
                      to: d(ev.to),
                    })
                  : t("Act.editionLine", { from: d(ev.from) })
                : t("Act.editionLine", { from: d(act.dates.in_force) })}
          </span>
          {act.editions.length > 1 && (
            <>
              <span className="text-muted mx-2">·</span>
              <Link
                href={`/acts/${act.arlis_id}?tab=about#editions`}
                className="text-primary hover:underline"
              >
                {t("Act.editionsAll", { count: act.editions.length })}
              </Link>
            </>
          )}
          {compare?.prev && (
            <>
              <span className="text-muted mx-2">·</span>
              <Link
                href={compare.prev}
                className="text-primary hover:underline"
              >
                {t("Act.comparePrev")}
              </Link>
            </>
          )}
          {compare?.next && (
            <>
              <span className="text-muted mx-2">·</span>
              <Link
                href={compare.next}
                className="text-primary hover:underline"
              >
                {t("Act.compareNext")}
              </Link>
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ActActions
            actId={act.arlis_id}
            baseId={act.base_id ?? act.arlis_id}
            title={act.title}
            titles={titles ?? undefined}
            number={act.number || null}
            lang={act.lang}
          />
          <AskPanel actId={act.arlis_id} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <span className="text-muted">{t("Act.languages")}:</span>
          <nav
            aria-label={t("Act.languages")}
            className="flex flex-wrap gap-1.5"
          >
            {LANGS.map((l) => {
              const v = versions[l];
              const current = l === act.lang;
              if (!v && aiLangs.includes(l))
                return (
                  <Link
                    key={l}
                    href={`/acts/${versions.hy?.arlis_id ?? act.arlis_id}/parallel?to=${l}`}
                    title={t("Parallel.ai")}
                    className="border-border-strong hover:border-fg rounded-[3px] border border-dashed px-2.5 py-1 font-medium"
                  >
                    {t("Parallel.langAi", { lang: t(`Lang.${l}`) })}
                  </Link>
                );
              if (!v)
                return (
                  <span
                    key={l}
                    aria-disabled
                    className="text-muted/60 border-border rounded-[3px] border border-dashed px-2.5 py-1"
                  >
                    {t(`Lang.${l}`)}
                  </span>
                );
              return (
                <Link
                  key={l}
                  href={`/acts/${v.arlis_id}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "rounded-[3px] border px-2.5 py-1 font-medium",
                    current
                      ? "bg-primary text-primary-fg border-primary"
                      : "border-border-strong hover:border-fg",
                  )}
                >
                  {t(`Lang.${l}`)}
                </Link>
              );
            })}
          </nav>
          {(LANGS.some((l) => l !== "hy" && versions[l]) ||
            aiLangs.length > 0) && (
            <Link
              href={`/acts/${versions.hy?.arlis_id ?? act.arlis_id}/parallel${act.lang !== "hy" ? `?to=${act.lang}` : ""}`}
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              {t("Parallel.open")}
            </Link>
          )}
        </div>
      </div>

      <nav
        aria-label={t("Act.tabs")}
        className="border-fg flex gap-1 overflow-x-auto border-b-2"
      >
        {tabs.map(([k, label]) => (
          <Link
            key={k}
            href={
              k === "document"
                ? `/acts/${act.arlis_id}`
                : `/acts/${act.arlis_id}?tab=${k}`
            }
            aria-current={tab === k ? "page" : undefined}
            scroll={false}
            className={cn(
              "-mb-[2px] border-b-[3px] px-3 py-2 text-sm whitespace-nowrap",
              tab === k
                ? "border-primary font-semibold"
                : "text-muted hover:text-fg border-transparent",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
