import { getTranslations } from "next-intl/server";
import Badge from "@/components/ui/Badge";
import { cn } from "@/components/ui/cn";
import { Link } from "@/i18n/navigation";
import { addressShort } from "@/lib/cite";
import { getArticle } from "@/lib/data";
import { getChecklists } from "@/lib/data/checklists";
import type { Lang } from "@/lib/data/types";
import { normAnchor } from "@/lib/search/citation";
import ChecklistForm from "./ChecklistForm";

const TONE = { approved: "ok", draft: "warn", rejected: "danger" } as const;

/**
 * Step 17: the lawyer checks each contract checklist before the risk analysis may use it: every
 * item with its norm in the current edition, so the quote can be compared with the text.
 */
export default async function ChecklistReview({
  selected,
  locale,
}: {
  selected?: string;
  locale: Lang;
}) {
  const t = await getTranslations("AdminChecklists");
  const list = await getChecklists();
  if (!list.length) return <p className="text-muted">{t("empty")}</p>;
  const c = list.find((x) => x.type === selected) ?? list[0];
  const norms = await Promise.all(
    c.items.map((i) =>
      i.address ? getArticle(i.address) : Promise.resolve(null),
    ),
  );
  const role = (id: string | null) =>
    id ? (c.roles.find((r) => r.id === id)?.title[locale] ?? id) : null;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label={t("list")} className="flex flex-col">
        <h2 className="border-fg border-b-2 pb-2 font-semibold">{t("list")}</h2>
        <ol>
          {list.map((x) => (
            <li key={x.type} className="border-border border-b">
              <Link
                href={`/admin/review?tab=checklists&type=${x.type}`}
                aria-current={x.type === c.type ? "page" : undefined}
                className={cn(
                  "hover:bg-surface-2 flex flex-col gap-1 px-2 py-2.5 text-sm",
                  x.type === c.type && "bg-surface-2 border-primary border-l-4",
                )}
              >
                <span className="font-medium">{x.title[locale]}</span>
                <span className="flex items-center gap-2 text-xs">
                  <Badge tone={TONE[x.status]} dot>
                    {t(`status_${x.status}`)}
                  </Badge>
                  <span className="text-muted num">
                    {t("items", { n: x.items.length })}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <article className="flex min-w-0 flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h2 className="display text-[24px]">{c.title[locale]}</h2>
          <p className="text-muted text-sm">
            {t("meta", {
              roles: c.roles.map((r) => r.title[locale]).join(", "),
              model: c.generated_by,
              dropped: c.dropped ?? 0,
            })}
          </p>
          {c.reviewed_by && (
            <p className="text-sm">
              {t(`status_${c.status}`)}: {c.reviewed_by}
              {c.review_comment && `. ${c.review_comment}`}
            </p>
          )}
        </header>
        <ol className="flex flex-col">
          {c.items.map((it, k) => {
            const n = norms[k];
            return (
              <li
                key={it.id}
                className="border-border flex flex-col gap-1.5 border-b py-3 text-sm"
              >
                <p className="flex flex-wrap items-center gap-2">
                  <code className="text-muted num text-xs">{it.id}</code>
                  <Badge
                    tone={it.kind === "protective" ? "neutral" : "primary"}
                  >
                    {t(`kind_${it.kind}`)}
                  </Badge>
                  {role(it.side) && (
                    <span className="text-muted text-xs">
                      {t("side", { role: role(it.side)! })}
                    </span>
                  )}
                  {it.practice && (
                    <span className="text-muted text-xs">{t("practice")}</span>
                  )}
                </p>
                <p className="font-medium">{it.text[locale]}</p>
                {it.address && (
                  <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      {n?.address.article ? (
                        <Link
                          href={`/acts/${n.address.arlisId}#${normAnchor(n.address.article, n.address.part, n.address.point)}`}
                          className="text-primary num text-xs hover:underline"
                        >
                          {addressShort(it.address, locale)}
                        </Link>
                      ) : (
                        <span className="text-danger text-xs">
                          {t("normMissing")}
                        </span>
                      )}
                      <blockquote
                        lang="hy"
                        className="border-border-strong border-l-2 pl-2 font-serif"
                      >
                        {it.quote}
                      </blockquote>
                    </div>
                    {n && (
                      <details>
                        <summary className="text-primary cursor-pointer text-xs">
                          {t("normText")}
                        </summary>
                        <p
                          lang="hy"
                          className="bg-surface-2 mt-1 rounded-[3px] px-2 py-1.5 font-serif whitespace-pre-line"
                        >
                          {(
                            n.point?.text ??
                            n.part?.text ??
                            (n.article.parts ?? [])
                              .map((p) => p.text)
                              .join("\n")
                          ).slice(0, 2000)}
                        </p>
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <ChecklistForm
          key={c.type}
          type={c.type}
          items={c.items.map((i) => ({ id: i.id, text: i.text[locale] }))}
        />
      </article>
    </div>
  );
}
