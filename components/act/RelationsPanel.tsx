import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getRelatedActs } from "@/lib/data";
import type { Act, Lang, RelatedAct } from "@/lib/data/types";
import type { XrefContext } from "@/lib/xref/resolve";
import { formatDate } from "../format";
import MentionsPanel from "./MentionsPanel";
import PracticePanel from "./PracticePanel";
import { practiceActId } from "@/lib/practice";
import { faqForAct, faqText } from "@/lib/faq";
import { ARTICLE } from "./labels";

const ARLIS = "https://www.arlis.am/hy/acts/";
/** Entries shown before "show all". */
const SHOW = 6;

type Group =
  "amends" | "related" | "clarifications" | "unconstitutional" | "precedents";
const GROUPS: {
  key: Group;
  label:
    | "unconstitutional"
    | "clarifications"
    | "precedents"
    | "amends"
    | "relatedActs";
}[] = [
  { key: "unconstitutional", label: "unconstitutional" },
  { key: "clarifications", label: "clarifications" },
  { key: "precedents", label: "precedents" },
  { key: "amends", label: "amends" },
  { key: "related", label: "relatedActs" },
];

interface Entry {
  key: string;
  href: string;
  external: boolean;
  title: string;
  titleLang?: string;
  meta: string;
}

/** A working-set act for an ARLIS id (base act or any of its documents), in the reader's language. */
function inWorkingSet(
  xref: XrefContext,
  id: number,
  lang: Lang,
): number | undefined {
  const direct = xref.workingSet.get(id);
  if (direct) return direct[lang] ?? direct.hy;
  for (const v of xref.workingSet.values())
    if (Object.values(v).includes(id)) return v[lang] ?? v.hy;
  return undefined;
}

function EntryList({
  entries,
  showAll,
}: {
  entries: Entry[];
  showAll: string;
}) {
  const item = (e: Entry) => (
    <li key={e.key} className="border-border border-b py-2 last:border-b-0">
      {e.external ? (
        <a
          href={e.href}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-primary block leading-snug underline-offset-2 hover:underline"
        >
          <span lang={e.titleLang} className="line-clamp-3">
            {e.title}
          </span>
        </a>
      ) : (
        <Link
          href={e.href}
          className="text-primary block leading-snug underline-offset-2 hover:underline"
        >
          <span lang={e.titleLang} className="line-clamp-3">
            {e.title}
          </span>
        </Link>
      )}
      {e.meta && (
        <span className="text-muted num mt-0.5 block text-xs">{e.meta}</span>
      )}
    </li>
  );
  return (
    <>
      <ul className="text-[13px]">{entries.slice(0, SHOW).map(item)}</ul>
      {entries.length > SHOW && (
        <details className="group">
          <summary className="text-primary cursor-pointer list-none py-1.5 text-[13px] font-medium group-open:hidden hover:underline">
            {showAll}
          </summary>
          <ul className="text-[13px]">{entries.slice(SHOW).map(item)}</ul>
        </details>
      )}
    </>
  );
}

function Section({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <h3
        id={id}
        className="border-border flex items-baseline justify-between gap-2 border-b pb-1.5 font-sans text-[13px] font-semibold"
      >
        {title}
        {count !== undefined && (
          <span className="text-muted num font-normal">{count}</span>
        )}
      </h3>
      {children}
    </section>
  );
}

/**
 * Links of the document: amending acts (from the edition history), related acts, official
 * clarifications and Constitutional Court decisions from ARLIS, and where the article in view
 * is cited, court practice on it, and editorial answers (step 11) that cite its articles.
 */
export default async function RelationsPanel({
  act,
  xref,
}: {
  act: Act;
  xref: XrefContext;
}) {
  const t = await getTranslations("Act");
  const tf = await getTranslations("Faq");
  const format = await getFormatter();
  const locale = (await getLocale()) as Lang;
  const d = (iso?: string | null) => formatDate(format, iso);

  const answers: Entry[] = (await faqForAct(practiceActId(act))).map(
    ({ article, question }) => ({
      key: question.id,
      href: `/faq/${question.id}`,
      external: false,
      title: faqText(question.question, locale),
      titleLang: locale,
      meta: `${ARTICLE[locale]} ${article}`,
    }),
  );

  const ids = GROUPS.flatMap((g) => act.relations[g.key] ?? []);
  const related = ids.length ? await getRelatedActs(ids) : {};

  const changes: Entry[] = [...act.editions]
    .filter((e) => e.date || e.changing_act)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .map((e, i) => {
      const number =
        e.changing_act?.replace(/^[\d.]+,\s*/, "").replace(/,$/, "") ?? "";
      const own = e.changing_act_id
        ? inWorkingSet(xref, e.changing_act_id, act.lang)
        : undefined;
      return {
        key: `${e.changing_act_id ?? i}-${e.date}`,
        href: own
          ? `/acts/${own}`
          : e.changing_act_id
            ? `${ARLIS}${e.changing_act_id}`
            : "",
        external: !own,
        title:
          number ||
          (e.changing_act_id ? t("notInDump", { id: e.changing_act_id }) : "—"),
        meta: d(e.date),
      };
    })
    .filter((e) => e.href);

  const entry = (id: number): Entry => {
    const r: RelatedAct | undefined = related[id];
    const own = inWorkingSet(xref, id, locale);
    const titleLang = r
      ? ((r.titles[locale]
          ? locale
          : r.titles.hy
            ? "hy"
            : Object.keys(r.titles)[0]) as Lang)
      : undefined;
    return {
      key: String(id),
      href: own ? `/acts/${own}` : `${ARLIS}${id}`,
      external: !own,
      title: (titleLang && r?.titles[titleLang]) || t("notInDump", { id }),
      titleLang,
      meta: [r?.number, d(r?.adopted)].filter(Boolean).join(", "),
    };
  };

  const groups = GROUPS.map((g) => ({
    ...g,
    entries: (act.relations[g.key] ?? []).map(entry),
  })).filter((g) => g.entries.length);

  return (
    <div className="flex flex-col gap-6">
      <h2 className="border-fg border-b-2 pb-2 font-semibold">
        {t("relations")}
      </h2>

      <MentionsPanel actId={act.arlis_id} />

      <PracticePanel actId={practiceActId(act)} />

      {changes.length > 0 && (
        <Section id="rel-changes" title={t("changes")} count={changes.length}>
          <EntryList
            entries={changes}
            showAll={t("showAll", { count: changes.length })}
          />
        </Section>
      )}

      {groups.map((g) => (
        <Section
          key={g.key}
          id={`rel-${g.key}`}
          title={t(g.label)}
          count={g.entries.length}
        >
          <EntryList
            entries={g.entries}
            showAll={t("showAll", { count: g.entries.length })}
          />
        </Section>
      ))}

      <Section
        id="rel-answers"
        title={tf("panelTitle")}
        count={answers.length || undefined}
      >
        {answers.length ? (
          <EntryList
            entries={answers}
            showAll={t("showAll", { count: answers.length })}
          />
        ) : (
          <p className="text-muted py-2 text-[13px]">{tf("panelEmpty")}</p>
        )}
      </Section>
    </div>
  );
}
