import UsefulVote from "@/components/UsefulVote";
import JournalRecorder from "@/components/JournalRecorder";
import { aiConfigured } from "@/lib/ai/client";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import ActHeader, { type ActTab } from "@/components/act/ActHeader";
import AboutAct from "@/components/act/AboutAct";
import ActBriefPanel from "@/components/act/ActBriefPanel";
import EditionsList from "@/components/act/EditionsList";
import LeftPanel from "@/components/act/LeftPanel";
import { MarksPainter } from "@/components/act/MyMarks";
import ActBody from "@/components/act/ActBody";
import DocSearch from "@/components/act/DocSearch";
import NormActions from "@/components/act/NormActions";
import RfComparePanel from "@/components/act/RfComparePanel";
import RelationsPanel from "@/components/act/RelationsPanel";
import TocPanel from "@/components/act/TocPanel";
import EmptyState from "@/components/EmptyState";
import EditionChanges from "@/components/changes/EditionChanges";
import { BookIcon } from "@/components/ui/icons";
import { tocHtml } from "@/lib/act-html";
import {
  getAct,
  getActOrEdition,
  getEditionHistory,
  getAiTranslationIndex,
  getTitles,
  getTranslationFor,
  getRfComparable,
} from "@/lib/data";
import { localTitle } from "@/components/titles";
import { xrefContext } from "@/lib/xref/context";
import type { Act, ActListItem, Lang } from "@/lib/data/types";
import ActSkeleton from "./skeleton";

type Props = PageProps<"/[locale]/acts/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, locale } = await params;
  const act = await getActOrEdition(Number(id));
  if (!act) return { title: id };
  const titles =
    act.lang === "hy"
      ? await getTitles(act.historic?.current_id ?? act.arlis_id)
      : null;
  return {
    title: localTitle(
      { ...titles, [act.lang]: act.title },
      locale as Lang,
      act.title,
    ).text,
  };
}

/** The Armenian act and its translations in the working set. */
/** Comparison with the neighbouring editions whose texts are in the editions store. */
async function compareLinks(act: Act) {
  if (act.lang !== "hy") return undefined;
  const storeId = act.historic?.current_id ?? act.arlis_id;
  const history = await getEditionHistory(storeId);
  if (!history) return undefined;
  const usable = history.editions.filter((e) => e.available);
  const i = usable.findIndex((e) => e.id === act.arlis_id);
  if (i < 0) return undefined;
  const prev = usable[i + 1];
  const next = usable[i - 1];
  return {
    prev: prev
      ? `/acts/${storeId}/compare?from=${prev.id}&to=${act.arlis_id}`
      : undefined,
    next: next
      ? `/acts/${storeId}/compare?from=${act.arlis_id}&to=${next.id}`
      : undefined,
  };
}

/** The act's language versions, from its own links to translations (any act of the base). */
async function versionsOf(act: Act): Promise<Partial<Record<Lang, ActListItem>>> {
  // only the fields a list row has: the texts stay out of the page payload
  const slim = (a: Act) => {
    const { structure: _s, parts: _p, annexes: _a, preamble: _pr, editions: _e, relations: _r, ...rest } = a;
    void _s; void _p; void _a; void _pr; void _e; void _r;
    return rest as unknown as ActListItem;
  };
  const hy = act.lang === "hy" ? act : await getAct(act.original_id);
  const out: Partial<Record<Lang, ActListItem>> = {};
  if (!hy) return { [act.lang]: slim(act) };
  out.hy = slim(hy);
  await Promise.all(
    (["ru", "en"] as Lang[]).map(async (l) => {
      const id = hy.translations?.[l];
      const tr = id === act.arlis_id ? act : id ? await getAct(id) : null;
      if (tr) out[l] = slim(tr);
    }),
  );
  return out;
}

async function ActDetails({ params, searchParams }: Props) {
  const { id, locale } = await params;
  const sp = await searchParams;
  const tab: ActTab =
    sp.tab === "about" || sp.tab === "brief" ? sp.tab : "document";
  const t = await getTranslations("Act");
  const act = await getActOrEdition(Number(id));
  if (!act)
    return (
      <EmptyState icon={<BookIcon />} title={t("title", { id })}>
        {t("notLoaded")}
      </EmptyState>
    );

  const versions = await versionsOf(act);
  const hyId = act.lang === "hy" ? act.arlis_id : act.original_id;
  const aiLangs = (await getAiTranslationIndex())[hyId] ?? [];
  const hasToc = act.structure.length > 0;
  // Titles and contents in the interface language when a translation exists (B1).
  const titles = await getTitles(act.historic?.current_id ?? hyId);
  const tocTr =
    hasToc && tab === "document" && act.lang === "hy" && locale !== "hy"
      ? (
          await getTranslationFor(
            act.historic
              ? ((await getAct(act.historic.current_id)) ?? act)
              : act,
            locale as Lang,
          )
        )?.act
      : null;
  const xref = await xrefContext(act);
  // Base act of this document (a translation shares its Armenian original's base).
  // A translation without its own relations shows the Armenian original's.
  const relationsOf =
    act.lang !== "hy" &&
    !act.editions.length &&
    !Object.values(act.relations).some((v) => v.length)
      ? ((await getAct(act.original_id)) ?? act)
      : act;
  const base =
    [...xref.workingSet].find(([, v]) =>
      Object.values(v).includes(act.arlis_id),
    )?.[0] ??
    act.base_id ??
    null;

  // Step 16: «Как в России» for articles of the Armenian edition in force that have a concordance.
  const rfArticles =
    tab === "document" &&
    act.lang === "hy" &&
    aiConfigured("compare-rf") &&
    act.status === "active" &&
    !act.edition_valid?.to
      ? await getRfComparable(act.base_id ?? act.arlis_id)
      : [];

  return (
    <div className="flex flex-col gap-6">
      <JournalRecorder
        kind="doc"
        id={act.arlis_id}
        title={act.title}
        titles={titles ?? undefined}
        number={act.number || null}
        lang={act.lang}
      />
      <ActHeader
        titles={titles}
        act={act}
        versions={versions}
        aiLangs={aiLangs}
        tab={tab}
        compare={await compareLinks(act)}
      />
      {tab === "document" && act.lang === "hy" && (
        <EditionChanges editionId={act.arlis_id} locale={locale as Lang} />
      )}
      <div
        className={
          tab === "document"
            ? "grid grid-cols-1 gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10 xl:grid-cols-[15rem_minmax(0,1fr)_16rem] xl:gap-x-12"
            : "grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_16rem] xl:gap-x-12"
        }
      >
        {tab === "document" && (
          <aside
            data-toc-scroll
            data-print-hide
            className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto"
          >
            <LeftPanel
              actId={act.arlis_id}
              toc={
                hasToc ? (
                  <TocPanel
                    html={tocHtml(act, tocTr)}
                    title={t("contents")}
                    embedded
                  />
                ) : null
              }
              editions={<EditionsList act={act} compact />}
            />
          </aside>
        )}
        {tab === "about" && (
          <AboutAct act={act} versions={versions} aiLangs={aiLangs} />
        )}
        {tab === "brief" && <ActBriefPanel act={act} hyId={hyId} />}
        {tab === "document" && (
          <div className="max-w-[46rem] min-w-0">
            <Suspense fallback={<div className="h-[74px]" />}>
              <DocSearch
                actId={act.arlis_id}
                lang={act.lang}
                ai={aiConfigured()}
              />
            </Suspense>
            <ActBody act={act} xref={xref} />
            <UsefulVote
              target={`act:${act.arlis_id}`}
              className="border-border mt-8 border-t pt-4"
            />
            <MarksPainter actId={act.arlis_id} />
            <NormActions
              actId={act.arlis_id}
              ai={aiConfigured()}
              rf={rfArticles}
              act={{
                lang: act.lang,
                title: act.title,
                number: act.number || null,
                adopted: act.dates.adopted,
                base,
                style: xref.style,
              }}
            />
            {rfArticles.length > 0 && <RfComparePanel actId={act.arlis_id} />}
          </div>
        )}
        <aside
          data-print-hide
          aria-label={t("relations")}
          className={`min-w-0 xl:sticky xl:top-20 xl:row-start-1 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto ${tab === "document" ? "lg:col-start-2 xl:col-start-3" : "xl:col-start-2"}`}
        >
          <RelationsPanel
            act={{ ...relationsOf, arlis_id: act.arlis_id, lang: act.lang }}
            xref={xref}
          />
        </aside>
      </div>
    </div>
  );
}

export default function ActPage(props: Props) {
  return (
    <Suspense fallback={<ActSkeleton />}>
      <ActDetails {...props} />
    </Suspense>
  );
}
