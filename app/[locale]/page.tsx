import { getLocale, getTranslations } from "next-intl/server";
import { formatDate } from "@/components/format";
import SearchBox from "@/components/SearchBox";
import { shortTitle } from "@/components/titles";
import ProfileHome, {
  type FeedRow,
  type ProfileVariant,
} from "@/components/home/ProfileHome";
import { ARTICLE } from "@/components/act/labels";
import { Link } from "@/i18n/navigation";
import { PROFILES, type Profile } from "@/lib/client/profile-types";
import FollowedChanges from "@/components/monitoring/FollowedChanges";
import { monitorRows } from "@/components/monitoring/rows";
import { getActList, getChanges, getExplainedIndex } from "@/lib/data";
import type {
  ActListItem,
  ChangeItem,
  ChangeKind,
  Lang,
} from "@/lib/data/types";
import { PROFILE_ACTS } from "@/lib/profiles";

const CODE_TYPES = new Set(["constitution", "code"]);
const DAY = 86_400_000;

export default async function HomePage() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const [all, ru, en, changes] = await Promise.all([
    getActList({ limit: 1000, sort: "title" }),
    getActList({ lang: "ru", limit: 0 }),
    getActList({ lang: "en", limit: 0 }),
    getChanges(),
  ]);

  const dataDate = all.items
    .reduce((m, a) => (a.fetched_at > m ? a.fetched_at : m), "")
    .slice(0, 10);
  const changedAt = (a: ActListItem) =>
    a.edition_valid?.from ?? a.last_change?.date ?? null;
  // "Recently changed" is measured from the data date, so the page does not depend on today's clock.
  const fresh = (a: ActListItem) => {
    const d = changedAt(a);
    return !!d && Math.abs(Date.parse(dataDate) - Date.parse(d)) <= 30 * DAY;
  };
  const titleIn = (a: ActListItem) =>
    a.type === "constitution"
      ? t("ActType.constitution")
      : shortTitle(a.titles[locale] ?? a.title);

  // A pile of code books lying flat: spine length follows the number of articles, the largest at the bottom.
  const codes = all.items
    .filter((a) => CODE_TYPES.has(a.type))
    .sort((a, b) => a.articles - b.articles);
  const maxArticles = Math.max(1, ...codes.map((a) => a.articles));

  // Profile pages: the current edition of each profile's acts and the changes that concern them.
  const byBase = new Map(all.items.map((a) => [a.base_id ?? a.arlis_id, a]));
  // Step 18: one line of explanation where the change of the article was explained.
  const notes = new Map<string, string>();
  for (const r of await getExplainedIndex())
    if (r.explained && r.summary) {
      const k = `${r.base_id}:${r.article}`;
      if (!notes.has(k)) notes.set(k, r.summary[locale as Lang]);
    }
  const row = (c: ChangeItem): FeedRow => {
    const a = byBase.get(c.base_id ?? c.act_id);
    const d = formatDate(locale, c.date);
    return {
      kind: c.kind,
      day: d.slice(0, 5),
      year: c.date.slice(0, 4),
      actId: c.act_id,
      title: a ? titleIn(a) : shortTitle(c.title),
      article: c.article,
      changingAct: c.changing_act,
      note: c.article ? (notes.get(`${c.base_id}:${c.article}`) ?? null) : null,
    };
  };
  // One line per act and day: a law coming into force touches many articles at once.
  const firstPerAct = (items: ChangeItem[]) => {
    const seen = new Set<string>();
    return items.filter((c) => {
      const k = `${c.act_id}|${c.date}|${c.kind}`;
      return !seen.has(k) && !!seen.add(k);
    });
  };
  const coming = firstPerAct(changes.items.filter((c) => c.kind !== "amended"));
  const amended = changes.items.filter((c) => c.kind === "amended");
  const variants = Object.fromEntries(
    PROFILES.map((p): [Profile, ProfileVariant] => {
      const mine = new Set(PROFILE_ACTS[p]);
      const ofMine = (c: ChangeItem) => mine.has(c.base_id ?? -1);
      const pick = (xs: ChangeItem[], n: number) =>
        [...xs.filter(ofMine), ...xs.filter((c) => !ofMine(c))].slice(0, n);
      return [
        p,
        {
          acts: PROFILE_ACTS[p]
            .map((b) => byBase.get(b))
            .filter((a): a is ActListItem => !!a)
            .map((a) => ({
              id: a.arlis_id,
              title: titleIn(a),
              number: a.number,
            })),
          coming: pick(coming, 6)
            .sort((a, b) => a.date.localeCompare(b.date))
            .map(row),
          recent: pick(amended, 6)
            .sort((a, b) => b.date.localeCompare(a.date))
            .map(row),
        },
      ];
    }),
  ) as Record<Profile, ProfileVariant>;
  const counts = { in_force: 0, lost_force: 0, amended: 0 } as Record<
    ChangeKind,
    number
  >;
  for (const c of firstPerAct(changes.items)) counts[c.kind]++;

  const examples = [t("Home.example1"), t("Home.example2"), t("Home.example3")];
  const figures: [string, string][] = [
    [String(all.total), t("Home.figActs")],
    [String(ru.total + en.total), t("Home.figTranslations")],
    [formatDate(locale, dataDate), t("Home.figDate")],
  ];

  return (
    <div className="flex flex-col gap-14 sm:gap-20">
      {/* First screen: search on the left, the register of changes on the right. */}
      <section className="flex flex-col">
        <div className="flex max-w-4xl flex-col gap-6 lg:pt-4">
          <h1 className="display text-[38px] text-balance sm:text-[52px]">
            {t("Home.title")}
          </h1>
          <p className="text-muted max-w-[56ch] text-base sm:text-lg">
            {t("Home.lead")}
          </p>
          <SearchBox size="lg" />
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span className="text-muted">{t("Home.examples")}</span>
            {examples.map((q) => (
              <Link
                key={q}
                href={`/search?q=${encodeURIComponent(q)}`}
                className="text-primary underline decoration-1 underline-offset-4 hover:decoration-2"
              >
                {q}
              </Link>
            ))}
          </p>
          <dl className="border-border mt-2 grid grid-cols-3 border-t pt-4">
            {figures.map(([v, k]) => (
              <div key={k} className="flex flex-col gap-0.5">
                <dd className="display num order-first text-2xl sm:text-3xl">
                  {v}
                </dd>
                <dt className="text-muted text-sm">{k}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <ProfileHome
        variants={variants}
        counts={counts}
        article={ARTICLE[locale as Lang]}
      />

      <FollowedChanges rows={(await monitorRows(locale as Lang)).rows} />

      {/* Codes as a pile of books */}
      <section aria-labelledby="codes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="codes" className="display text-[28px] sm:text-[34px]">
            {t("Home.codesTitle")}
          </h2>
          <p className="text-muted text-sm">{t("Home.codesLegend")}</p>
        </div>
        <ul className="flex flex-col gap-[3px]">
          {codes.map((a, i) => {
            const ratio = a.articles / maxArticles;
            return (
              <li key={a.arlis_id}>
                <Link
                  href={`/acts/${a.arlis_id}`}
                  style={{ "--w": ratio } as React.CSSProperties}
                  className={[
                    "group relative flex min-h-11 w-[calc(72%+28%*var(--w))] items-center gap-3 rounded-r-[3px] border-l-[6px] border-[var(--primary)] py-2 pr-3 pl-4 sm:w-[calc(34%+66%*var(--w))]",
                    i % 2
                      ? "bg-[color-mix(in_srgb,var(--primary)_9%,var(--bg))]"
                      : "bg-[color-mix(in_srgb,var(--primary)_15%,var(--bg))]",
                    "hover:bg-[color-mix(in_srgb,var(--primary)_24%,var(--bg))]",
                  ].join(" ")}
                >
                  {fresh(a) && (
                    <span
                      title={t("Home.freshTab")}
                      className="absolute top-0 -left-[6px] h-full w-[6px] bg-[var(--accent)]"
                    />
                  )}
                  <span className="min-w-0 flex-1 leading-tight font-semibold [overflow-wrap:anywhere] hyphens-auto">
                    {titleIn(a)}
                  </span>
                  <span className="text-muted num hidden shrink-0 text-xs sm:inline">
                    {a.number}
                  </span>
                  <span className="num shrink-0 text-sm font-semibold">
                    {a.articles}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="text-muted flex items-center gap-2 text-sm">
          <span
            aria-hidden
            className="inline-block h-3 w-[6px] bg-[var(--accent)]"
          />
          {t("Home.freshTab")}
        </p>
      </section>
    </div>
  );
}
