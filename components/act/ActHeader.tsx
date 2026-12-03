import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Act, ActListItem, Lang } from "@/lib/data/types";
import { ActStatusBadge, ActTypeBadge, TranslationBadge } from "../badges";
import { formatDate } from "../format";
import { cn } from "../ui/cn";
import { ExternalIcon } from "../ui/icons";

const LANGS: Lang[] = ["hy", "ru", "en"];

export default function ActHeader({
  act,
  versions,
}: {
  act: Act;
  /** The Armenian act and its translations present in the working set, by language. */
  versions: Partial<Record<Lang, ActListItem>>;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const d = (iso?: string | null) => formatDate(format, iso);
  const ev = act.edition_valid;
  const newest = [...act.editions]
    .filter((e) => e.date)
    .sort((a, b) => b.date!.localeCompare(a.date!))[0];

  const meta: [string, string][] = [];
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
      [d(newest.date), newest.changing_act?.replace(/^[\d.]+,\s*/, "")]
        .filter(Boolean)
        .join(", "),
    ]);
  const organ = act.organs?.enacted_by;
  if (organ)
    meta.push([
      t("Acts.organ"),
      t.has(`Organ.${organ}` as never) ? t(`Organ.${organ}` as never) : organ,
    ]);
  if (act.publication) meta.push([t("Act.publication"), act.publication]);

  return (
    <header className="flex flex-col gap-4">
      <nav aria-label="breadcrumb" className="text-muted text-sm">
        <Link href="/acts" className="hover:text-fg hover:underline">
          {t("Nav.acts")}
        </Link>
        <span aria-hidden className="mx-2">
          /
        </span>
        <span>{act.number || act.arlis_id}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <ActTypeBadge type={act.type} />
        <ActStatusBadge status={act.status} />
        {act.lang !== "hy" && (
          <TranslationBadge
            official={act.translation_official}
            outdated={act.translation_outdated}
          />
        )}
        {act.number && <span className="text-muted text-sm">{act.number}</span>}
      </div>
      <h1
        lang={act.lang}
        className="font-serif text-2xl leading-tight font-semibold text-balance sm:text-3xl"
      >
        {act.title}
      </h1>

      <dl className="border-border bg-surface grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border p-4 text-sm lg:grid-cols-3">
        {meta.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5">
            <dt className="text-muted text-xs">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label={t("Act.languages")}
          className="border-border bg-surface-2 flex w-fit rounded-lg border p-0.5 text-sm"
        >
          {LANGS.map((l) => {
            const v = versions[l];
            const current = l === act.lang;
            if (!v)
              return (
                <span
                  key={l}
                  className="text-muted/60 cursor-not-allowed rounded-md px-3 py-1.5"
                  aria-disabled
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
                  "rounded-md px-3 py-1.5 font-medium",
                  current
                    ? "bg-surface text-fg shadow-card"
                    : "text-muted hover:text-fg",
                )}
              >
                {t(`Lang.${l}`)}
              </Link>
            );
          })}
        </nav>
        <a
          href={act.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
        >
          {t("Act.openSource")} <ExternalIcon className="size-4" />
        </a>
      </div>
      <p className="text-muted text-xs">
        {t("Act.source")}: {act.data_source} ·{" "}
        {t("Act.fetched", { date: d(act.fetched_at.slice(0, 10)) })}
      </p>
    </header>
  );
}
