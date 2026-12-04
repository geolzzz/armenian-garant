import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CompareNav from "@/components/act/CompareNav";
import { ARTICLE } from "@/components/act/labels";
import { formatDate } from "@/components/format";
import { shortTitle } from "@/components/titles";
import { cn } from "@/components/ui/cn";
import Skeleton from "@/components/ui/Skeleton";
import { Link } from "@/i18n/navigation";
import { compareActs } from "@/lib/compare";
import { getActOrEdition, getEditionHistory } from "@/lib/data";
import type { StoredEdition } from "@/lib/data/types";
import { withContext, type DiffPiece } from "@/lib/diff";

type Props = PageProps<"/[locale]/acts/[id]/compare">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Compare");
  return { title: t("title") };
}

/** "N unchanged lines left out" in the changes-only view. */
function Gap({ lines, label }: { lines: number; label: string }) {
  return (
    <span className="text-muted my-1 block text-xs select-none" data-gap={lines}>
      ⋯ {label}
    </span>
  );
}

/** Index of the first highlighted piece of a side: the place the "next change" button scrolls to. */
function firstMark(pieces: DiffPiece[], side: "del" | "ins") {
  const i = pieces.findIndex((p) => p.op === side && /\S/.test(p.text));
  return i >= 0 ? i : pieces.findIndex((p) => p.op === "del" || p.op === "ins");
}

/** Old text: unchanged words and deletions. */
function Left({ pieces, gap }: { pieces: DiffPiece[]; gap: (n: number) => string }) {
  const mark = firstMark(pieces, "del");
  return pieces.map((p, i) =>
    p.op === "gap" ? (
      <Gap key={i} lines={p.lines ?? 0} label={gap(p.lines ?? 0)} />
    ) : p.op === "ins" ? (
      i === mark ? <span key={i} data-change-at="" /> : null
    ) : p.op === "del" ? (
      <del key={i} className="diff-del" data-change-at={i === mark ? "" : undefined}>
        {p.text}
      </del>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  );
}

/** New text with insertions; on phones the deletions are shown here too (one column). */
function Right({ pieces, gap }: { pieces: DiffPiece[]; gap: (n: number) => string }) {
  const mark = firstMark(pieces, "ins");
  return pieces.map((p, i) =>
    p.op === "gap" ? (
      <Gap key={i} lines={p.lines ?? 0} label={gap(p.lines ?? 0)} />
    ) : p.op === "del" ? (
      <del
        key={i}
        className="diff-del md:hidden"
        data-change-at={i === mark ? "" : undefined}
      >
        {p.text}
      </del>
    ) : p.op === "ins" ? (
      <ins key={i} className="diff-ins" data-change-at={i === mark ? "" : undefined}>
        {p.text}
      </ins>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  );
}

async function Body({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const actId = Number(id);
  const [t, format, history] = await Promise.all([
    getTranslations("Compare"),
    getFormatter(),
    getEditionHistory(actId),
  ]);
  if (!history) notFound();
  const usable = history.editions.filter((e) => e.available);
  const byId = new Map(usable.map((e) => [e.id, e]));
  const pos = (e: StoredEdition) => usable.indexOf(e); // 0 = newest
  const to = byId.get(Number(sp.to)) ?? usable[0];
  const olderThan = (e: StoredEdition) => usable[pos(e) + 1];
  const from = byId.get(Number(sp.from)) ?? olderThan(to);
  if (!to || !from || from === to) notFound();

  const [a, b] = await Promise.all([
    getActOrEdition(from.id),
    getActOrEdition(to.id),
  ]);
  if (!a || !b) notFound();
  const rows = compareActs(a, b);
  const changed = rows.filter((r) => r.state !== "same");
  const view =
    sp.view === "all"
      ? "all"
      : sp.view === "changes"
        ? "changes"
        : rows.length > 400
          ? "changes"
          : "all";
  const shown = view === "changes" ? changed : rows;
  const art = ARTICLE[b.lang];
  const gap = (n: number) => t("gap", { n });

  const label = (e: StoredEdition) =>
    e.current
      ? t("current")
      : t("editionOf", {
          date: e.date ? formatDate(format, e.date) : "—",
          act: (e.changing_act ?? "")
            .replace(/^[\d.]+,\s*/, "")
            .replace(/,$/, ""),
        });
  const period = (e: StoredEdition) =>
    e.valid?.from
      ? e.valid.to
        ? t("validRange", {
            from: formatDate(format, e.valid.from),
            to: formatDate(format, e.valid.to),
          })
        : t("validFrom", { from: formatDate(format, e.valid.from) })
      : null;
  const href = (f: StoredEdition, tt: StoredEdition, v = view) =>
    `/acts/${actId}/compare?from=${f.id}&to=${tt.id}${v !== "all" ? `&view=${v}` : ""}`;

  const column = (side: "from" | "to") => {
    const e = side === "from" ? from : to;
    const older = usable[pos(e) + 1];
    const newer = usable[pos(e) - 1];
    // The old edition stays older than the new one.
    const canOlder = older && (side === "to" ? older !== from : true);
    const canNewer = newer && (side === "from" ? newer !== to : true);
    const link = (target: StoredEdition) =>
      side === "from" ? href(target, to) : href(from, target);
    return (
      <div
        className={cn(
          "flex min-w-0 flex-col gap-1",
          side === "from" && "hidden md:flex",
        )}
      >
        <div className="flex items-center gap-2">
          {canOlder ? (
            <Link
              href={link(older)}
              aria-label={t("older")}
              title={t("older")}
              className="text-primary px-1 text-lg leading-none"
            >
              ←
            </Link>
          ) : (
            <span className="text-muted px-1 text-lg leading-none opacity-30">
              ←
            </span>
          )}
          <span className="font-semibold">{label(e)}</span>
          {canNewer ? (
            <Link
              href={link(newer)}
              aria-label={t("newer")}
              title={t("newer")}
              className="text-primary px-1 text-lg leading-none"
            >
              →
            </Link>
          ) : (
            <span className="text-muted px-1 text-lg leading-none opacity-30">
              →
            </span>
          )}
        </div>
        <span className="text-muted text-xs">
          {period(e) ?? ""}{" "}
          <Link href={`/acts/${e.id}`} className="text-primary hover:underline">
            {t("goTo")}
          </Link>
        </span>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t("viewLabel")} className="border-fg flex border-b-2">
          {(["all", "changes"] as const).map((v) => (
            <Link
              key={v}
              href={href(from, to, v)}
              scroll={false}
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "-mb-[2px] border-b-[3px] px-3 py-2 text-sm",
                view === v
                  ? "border-primary font-semibold"
                  : "text-muted hover:text-fg border-transparent",
              )}
            >
              {v === "all"
                ? t("viewAll")
                : t("viewChanges", { n: changed.length })}
            </Link>
          ))}
        </nav>
        <CompareNav total={changed.length} />
      </div>
      <div className="bg-bg/95 border-fg sticky top-14 z-10 grid grid-cols-1 gap-x-8 border-b-2 py-2 backdrop-blur sm:top-16 md:grid-cols-2">
        {column("from")}
        {column("to")}
      </div>
      <p className="text-muted text-xs md:hidden">{t("mobileNote")}</p>
      {shown.length === 0 ? (
        <p className="py-6">{t("noChanges")}</p>
      ) : (
        <div className="flex flex-col">
          {shown.map((r) => (
            <section
              key={r.key}
              id={r.key}
              tabIndex={r.state !== "same" ? -1 : undefined}
              data-change={r.state !== "same" ? "" : undefined}
              className={cn(
                "border-border scroll-mt-40 border-b py-3 [contain-intrinsic-size:auto_200px] [content-visibility:auto] focus:outline-none",
                r.kind === "heading" && "bg-surface-2",
              )}
            >
              <h3 className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-sm">
                {r.kind === "article" && (
                  <Link
                    href={`/acts/${to.id}#${r.key}`}
                    className="text-primary num font-semibold hover:underline"
                  >
                    {art} {r.number}
                  </Link>
                )}
                {r.state !== "same" && (
                  <span
                    className={cn(
                      "rounded-[2px] px-1.5 text-xs font-medium",
                      r.state === "added" && "bg-ok-soft text-ok",
                      r.state === "removed" && "bg-danger-soft text-danger",
                      r.state === "changed" && "bg-warn-soft text-warn",
                    )}
                  >
                    {t(`state_${r.state}`)}
                  </span>
                )}
              </h3>
              <div
                lang={b.lang}
                className="prose-law grid grid-cols-1 gap-x-8 text-[15px] leading-relaxed whitespace-pre-line md:grid-cols-2"
              >
                <div className="hidden md:block">
                  <Left pieces={view === "changes" ? withContext(r.pieces) : r.pieces} gap={gap} />
                </div>
                <div>
                  <Right pieces={view === "changes" ? withContext(r.pieces) : r.pieces} gap={gap} />
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** The act's name above the comparison. */
async function Head({ params }: { params: Props["params"] }) {
  const { id } = await params;
  const t = await getTranslations("Compare");
  const act = await getActOrEdition(Number(id));
  if (!act) notFound();
  return (
    <>
      <nav aria-label="breadcrumb" className="text-muted text-sm">
        <Link
          href={`/acts/${act.arlis_id}`}
          className="hover:text-fg hover:underline"
          lang={act.lang}
        >
          {shortTitle(act.title)}
        </Link>
      </nav>
      <h1 className="display text-[30px] sm:text-[38px]">{t("title")}</h1>
    </>
  );
}

export default function ComparePage(props: Props) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense fallback={<Skeleton className="h-20" />}>
        <Head params={props.params} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Body {...props} />
      </Suspense>
    </div>
  );
}
