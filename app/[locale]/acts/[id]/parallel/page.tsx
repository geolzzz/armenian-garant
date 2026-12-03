import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ParallelArticle from "@/components/act/ParallelArticle";
import ParallelSync from "@/components/act/ParallelSync";
import { nodeLabel } from "@/components/act/labels";
import { TranslationBadge } from "@/components/badges";
import EmptyState from "@/components/EmptyState";
import { formatDate } from "@/components/format";
import Skeleton from "@/components/ui/Skeleton";
import { cn } from "@/components/ui/cn";
import { BookIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { getAct, getTranslationFor } from "@/lib/data";
import type { Act, Lang, StructureNode } from "@/lib/data/types";

type Props = PageProps<"/[locale]/acts/[id]/parallel">;

const PAGE = 60;
const TARGETS: Lang[] = ["ru", "en"];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("Parallel");
  const act = await getAct(Number(id));
  return { title: act ? `${t("title")}: ${act.title}` : t("title") };
}

type Block =
  | { kind: "heading"; node: StructureNode; key: string }
  | { kind: "article"; node: StructureNode };

function blocksOf(nodes: StructureNode[], path = ""): Block[] {
  const out: Block[] = [];
  nodes.forEach((n, i) => {
    const p = path ? `${path}.${i}` : String(i);
    if (n.kind === "article") out.push({ kind: "article", node: n });
    else {
      out.push({ kind: "heading", node: n, key: `${n.kind}-${p}` });
      out.push(...blocksOf(n.children ?? [], p));
    }
  });
  return out;
}

/** Pages of about PAGE articles; a heading stays with the articles that follow it. */
function paginate(blocks: Block[]): Block[][] {
  const pages: Block[][] = [];
  let cur: Block[] = [];
  let count = 0;
  let pendingHeadings: Block[] = [];
  for (const b of blocks) {
    if (b.kind === "heading") {
      pendingHeadings.push(b);
      continue;
    }
    if (count >= PAGE) {
      pages.push(cur);
      cur = [];
      count = 0;
    }
    cur.push(...pendingHeadings, b);
    pendingHeadings = [];
    count++;
  }
  if (cur.length || pendingHeadings.length)
    pages.push([...cur, ...pendingHeadings]);
  return pages;
}

function articleIndex(act: Act): Map<string, StructureNode> {
  const m = new Map<string, StructureNode>();
  for (const b of blocksOf(act.structure))
    if (b.kind === "article") m.set(b.node.number, b.node);
  return m;
}

function headingIndex(act: Act): Map<string, StructureNode> {
  const m = new Map<string, StructureNode>();
  for (const b of blocksOf(act.structure))
    if (b.kind === "heading") m.set(b.key, b.node);
  return m;
}

function range(page: Block[]): { from: string; to: string } {
  const arts = page.filter((b) => b.kind === "article");
  return {
    from: arts[0]?.node.number ?? "",
    to: arts[arts.length - 1]?.node.number ?? "",
  };
}

async function Parallel({ params, searchParams }: Props) {
  const { id, locale } = await params;
  const sp = await searchParams;
  const t = await getTranslations();
  const format = await getFormatter();
  const shown = await getAct(Number(id));
  if (!shown)
    return (
      <EmptyState icon={<BookIcon />} title={t("Act.title", { id })}>
        {t("Act.notLoaded")}
      </EmptyState>
    );
  // The view is built around the Armenian original, whichever version was opened.
  const original =
    shown.lang === "hy" ? shown : ((await getAct(shown.original_id)) ?? shown);
  const wanted = String(sp.to ?? "");
  const to: Lang = TARGETS.includes(wanted as Lang)
    ? (wanted as Lang)
    : shown.lang !== "hy"
      ? shown.lang
      : locale === "en"
        ? "en"
        : "ru";
  const [tr, available] = await Promise.all([
    getTranslationFor(original, to),
    Promise.all(
      TARGETS.map(
        async (l) => [l, await getTranslationFor(original, l)] as const,
      ),
    ),
  ]);

  const pages = paginate(blocksOf(original.structure));
  const pageNo = Math.min(
    Math.max(1, Number(sp.page) || 1),
    Math.max(1, pages.length),
  );
  const page = pages[pageNo - 1] ?? [];
  const trArticles = tr ? articleIndex(tr.act) : new Map();
  const trHeadings = tr ? headingIndex(tr.act) : new Map();
  const href = (p: number, l: Lang = to) =>
    `/acts/${original.arlis_id}/parallel?to=${l}${p > 1 ? `&page=${p}` : ""}`;
  // Acts without articles (most decisions) have one body: shown as a single row.
  const body = !original.structure.length;

  const nav = pages.length > 1 && (
    <nav
      aria-label={t("Parallel.pages")}
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      {pageNo > 1 && (
        <Link
          href={href(pageNo - 1)}
          className="text-primary font-medium hover:underline"
        >
          ← {t("Parallel.prev")}
        </Link>
      )}
      <ul className="flex w-full gap-1 overflow-x-auto pb-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:pb-0">
        {pages.map((p, i) => {
          const r = range(p);
          return (
            <li key={i}>
              <Link
                href={href(i + 1)}
                aria-current={i + 1 === pageNo ? "page" : undefined}
                className={cn(
                  "num rounded-[3px] border px-2 py-0.5 whitespace-nowrap",
                  i + 1 === pageNo
                    ? "border-primary bg-primary text-primary-fg"
                    : "border-border hover:border-fg",
                )}
              >
                {r.from === r.to ? r.from : `${r.from}–${r.to}`}
              </Link>
            </li>
          );
        })}
      </ul>
      {pageNo < pages.length && (
        <Link
          href={href(pageNo + 1)}
          className="text-primary font-medium hover:underline"
        >
          {t("Parallel.next")} →
        </Link>
      )}
    </nav>
  );

  return (
    <div className="flex flex-col gap-5">
      <ParallelSync />
      <header className="flex flex-col gap-3">
        <nav aria-label="breadcrumb" className="text-muted text-sm">
          <Link
            href={`/acts/${original.arlis_id}`}
            className="hover:text-fg underline-offset-4 hover:underline"
          >
            {t("Parallel.backToCard")}
          </Link>
        </nav>
        <h1 className="display text-[26px] text-balance sm:text-[34px]">
          {t("Parallel.title")}
        </h1>
        <p lang="hy" className="font-semibold">
          {original.title}
          {original.number && (
            <span className="text-muted num ml-2 font-normal">
              {original.number}
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-muted">{t("Parallel.target")}:</span>
          {available.map(([l, v]) => (
            <Link
              key={l}
              href={href(1, l)}
              aria-current={l === to ? "page" : undefined}
              className={cn(
                "rounded-[3px] border px-2.5 py-1 font-medium",
                l === to
                  ? "bg-primary text-primary-fg border-primary"
                  : v
                    ? "border-border-strong hover:border-fg"
                    : "border-border text-muted border-dashed",
              )}
            >
              {v?.kind === "ai"
                ? t("Parallel.langAi", { lang: t(`Lang.${l}`) })
                : t(`Lang.${l}`)}
            </Link>
          ))}
        </div>
        <p className="text-muted text-sm">{t("Parallel.hint")}</p>
      </header>

      {!tr ? (
        <EmptyState icon={<BookIcon />} title={t("Parallel.none")} />
      ) : (
        <>
          <div className="border-fg grid grid-cols-1 gap-x-8 gap-y-2 border-b-2 pb-2 md:grid-cols-2">
            <p className="font-semibold">
              {t("Parallel.original")} · {t("Lang.hy")}
            </p>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t(`Lang.${to}`)}</span>
                <TranslationBadge
                  official={
                    tr.kind === "ai" ? false : tr.act.translation_official
                  }
                  outdated={tr.act.translation_outdated}
                />
              </div>
              {tr.kind === "ai" ? (
                <p className="text-muted text-[13px]">
                  <span className="text-fg font-medium">
                    {t("Parallel.ai")}.
                  </span>{" "}
                  {t("Parallel.aiMeta", {
                    date: formatDate(
                      format,
                      tr.act.ai_translation?.translated_at?.slice(0, 10),
                    ),
                  })}
                </p>
              ) : (
                <p className="text-muted text-[13px]">
                  <a
                    href={tr.act.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    {t("Parallel.officialFrom")}
                  </a>
                </p>
              )}
            </div>
          </div>

          {nav}

          {body ? (
            <div
              data-row
              id="body"
              className="grid grid-cols-1 gap-x-8 gap-y-3 py-4 md:grid-cols-2"
            >
              <div
                lang="hy"
                className="prose-law flex flex-col gap-2 whitespace-pre-line"
              >
                {original.parts.map((p, i) => (
                  <p key={i}>{p.text}</p>
                ))}
              </div>
              <div
                lang={to}
                className="prose-law flex flex-col gap-2 whitespace-pre-line"
              >
                {tr.act.parts.map((p, i) => (
                  <p key={i}>{p.text}</p>
                ))}
              </div>
            </div>
          ) : (
            <ol className="flex flex-col">
              {page.map((b) =>
                b.kind === "heading" ? (
                  <li
                    key={b.key}
                    className="border-border mt-6 grid grid-cols-1 gap-x-8 border-b pb-2 font-sans md:grid-cols-2"
                  >
                    <p lang="hy">
                      <span className="text-muted block text-sm">
                        {nodeLabel(b.node, "hy")}
                      </span>
                      <span className="display block text-lg">
                        {b.node.title}
                      </span>
                    </p>
                    {trHeadings.get(b.key) && (
                      <p lang={to}>
                        <span className="text-muted block text-sm">
                          {nodeLabel(trHeadings.get(b.key)!, to)}
                        </span>
                        <span className="display block text-lg">
                          {trHeadings.get(b.key)!.title}
                        </span>
                      </p>
                    )}
                  </li>
                ) : (
                  <li
                    key={b.node.number}
                    id={`art-${b.node.number}`}
                    data-row
                    className="border-border data-[active]:bg-surface-2 grid cursor-pointer grid-cols-1 gap-x-8 gap-y-3 border-b px-2 py-4 [contain-intrinsic-size:auto_300px] [content-visibility:auto] md:grid-cols-2"
                  >
                    <ParallelArticle node={b.node} lang="hy" />
                    {trArticles.get(b.node.number) ? (
                      <ParallelArticle
                        node={trArticles.get(b.node.number)!}
                        lang={to}
                      />
                    ) : (
                      <p className="text-muted text-sm">
                        {t("Parallel.noArticle")}
                      </p>
                    )}
                  </li>
                ),
              )}
            </ol>
          )}

          {nav}
        </>
      )}
    </div>
  );
}

export default function ParallelPage(props: Props) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-64" />
        </div>
      }
    >
      <Parallel {...props} />
    </Suspense>
  );
}
