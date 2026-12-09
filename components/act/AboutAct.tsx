import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getAct } from "@/lib/data";
import type { Act, ActListItem, Lang } from "@/lib/data/types";
import { TranslationBadge } from "../badges";
import { ActRequisites } from "./ActHeader";
import EditionsList from "./EditionsList";

const LANGS: Lang[] = ["hy", "ru", "en"];

/** "About" tab: requisites, source, translations and the full list of editions. */
export default async function AboutAct({
  act,
  versions,
  aiLangs,
}: {
  act: Act;
  versions: Partial<Record<Lang, ActListItem>>;
  aiLangs: Lang[];
}) {
  const t = await getTranslations();
  const hyId = versions.hy?.arlis_id ?? act.arlis_id;
  // The badge needs what the source says about each translation.
  const full = Object.fromEntries(
    await Promise.all(
      LANGS.filter((l) => l !== "hy" && versions[l]).map(
        async (l) => [l, await getAct(versions[l]!.arlis_id)] as const,
      ),
    ),
  ) as Partial<Record<Lang, Act | null>>;
  const h2 = "border-fg border-b-2 pb-1 font-sans text-lg font-semibold";
  return (
    <div className="flex max-w-[46rem] flex-col gap-8">
      <section aria-labelledby="about-req" className="flex flex-col gap-3">
        <h2 id="about-req" className={h2}>
          {t("Act.requisites")}
        </h2>
        <ActRequisites act={act} />
      </section>

      <section aria-labelledby="about-tr" className="flex flex-col gap-3">
        <h2 id="about-tr" className={h2}>
          {t("Act.translationsTitle")}
        </h2>
        <ul className="flex flex-col">
          {LANGS.map((l) => {
            const v = versions[l];
            const ai = !v && aiLangs.includes(l);
            return (
              <li
                key={l}
                className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 text-sm"
              >
                <span className="w-24 font-medium">{t(`Lang.${l}`)}</span>
                {v ? (
                  <>
                    <Link
                      href={`/acts/${v.arlis_id}`}
                      className="text-primary hover:underline"
                    >
                      {l === "hy" ? t("Parallel.original") : v.title}
                    </Link>
                    {l !== "hy" && (
                      <TranslationBadge
                        official={full[l]?.translation_official ?? null}
                        outdated={!!full[l]?.translation_outdated}
                      />
                    )}
                  </>
                ) : ai ? (
                  <>
                    <Link
                      href={`/acts/${hyId}/parallel?to=${l}`}
                      className="text-primary hover:underline"
                    >
                      {t("Parallel.open")}
                    </Link>
                    <TranslationBadge official={false} outdated={false} />
                  </>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section
        id="editions"
        aria-labelledby="about-ed"
        className="flex scroll-mt-24 flex-col gap-3"
      >
        <h2 id="about-ed" className={h2}>
          {t("Act.editions")}
        </h2>
        <EditionsList act={act} />
      </section>
    </div>
  );
}
