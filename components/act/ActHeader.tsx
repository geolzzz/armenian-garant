import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Act, ActListItem, Lang } from "@/lib/data/types";
import { ActStatusBadge, TranslationBadge } from "../badges";
import { formatDate } from "../format";
import { cn } from "../ui/cn";
import { ExternalIcon } from "../ui/icons";
import AskPanel from "../ask/AskPanel";
import ActActions from "./ActActions";

const LANGS: Lang[] = ["hy", "ru", "en"];

/** Document card head: title, then the requisites as a ruled two-column register. */
export default function ActHeader({
  act,
  versions,
  aiLangs = [],
}: {
  act: Act;
  /** The Armenian act and its translations present in the working set, by language. */
  versions: Partial<Record<Lang, ActListItem>>;
  /** Languages with an AI translation (shown where there is no official one). */
  aiLangs?: Lang[];
}) {
  const t = useTranslations();
  const format = useFormatter();
  const d = (iso?: string | null) => formatDate(format, iso);
  const ev = act.edition_valid;
  const newest = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => b.date!.localeCompare(a.date!))[0];
  const typeLabel = t.has(`ActType.${act.type}` as never)
    ? t(`ActType.${act.type}` as never)
    : act.type;
  const organ = act.organs?.enacted_by;
  const past = [...act.editions]
    .filter((e) => e.date && e.date !== ev?.from)
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, 30);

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

  return (
    <header className="flex flex-col gap-5">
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
          lang={act.lang}
          className="display max-w-[30ch] text-[28px] text-balance sm:text-[40px]"
        >
          {act.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <ActActions actId={act.arlis_id} />
          <AskPanel actId={act.arlis_id} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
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
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-muted text-sm">{t("Act.languages")}</p>
            <nav
              aria-label={t("Act.languages")}
              className="flex flex-wrap gap-1.5 text-sm"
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
                className="text-primary text-sm font-medium underline-offset-4 hover:underline"
              >
                {t("Parallel.open")}
              </Link>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edition" className="text-muted text-sm">
              {t("Act.editionOnDate")}
            </label>
            {/* Choosing an edition by date arrives with the edition history (step 08). */}
            <select
              id="edition"
              defaultValue="current"
              aria-describedby="edition-note"
              className="border-border-strong bg-surface h-9 w-full rounded-[4px] border px-2 text-sm"
            >
              <option value="current">
                {t("Act.editionCurrent", {
                  from: d(ev?.from ?? act.dates.in_force),
                })}
              </option>
              {past.length > 0 && (
                <optgroup label={t("Act.editionPast")}>
                  {past.map((e, i) => (
                    <option key={i} disabled>
                      {d(e.date)}
                      {e.changing_act
                        ? ` (${e.changing_act.replace(/^[\d.]+,\s*/, "")})`
                        : ""}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <p id="edition-note" className="text-muted text-[13px]">
              {t("Act.editionsLater")}
            </p>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <a
              href={act.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
            >
              {t("Act.openSource")} <ExternalIcon className="size-4" />
            </a>
            <p className="text-muted text-[13px]">{act.data_source}</p>
            <p className="text-muted text-[13px]">
              {t("Act.fetched", { date: d(act.fetched_at.slice(0, 10)) })}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
