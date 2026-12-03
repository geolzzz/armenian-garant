import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PageHeader from "@/components/PageHeader";
import Button from "@/components/ui/Button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Ask");
  return { title: t("title") };
}

// Frame for step 06: conversation area, example questions, input. Sending is off until the
// server route with verified references exists.
export default async function AskPage() {
  const t = await getTranslations("Ask");
  const examples = [t("example1"), t("example2"), t("example3")];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("title")} lead={t("lead")} />
      <section className="border-fg flex flex-col gap-4 border-t-2 pt-5">
        <h2 className="font-semibold">{t("examplesTitle")}</h2>
        <ul className="border-border flex w-full flex-col border-t">
          {examples.map((q) => (
            <li key={q} className="border-border border-b py-2.5 text-left">
              {q}
            </li>
          ))}
        </ul>
      </section>
      <form className="flex flex-col gap-2" aria-describedby="ask-note">
        <label htmlFor="ask-input" className="sr-only">
          {t("title")}
        </label>
        <div className="border-border-strong bg-surface focus-within:border-primary flex items-end gap-2 rounded-[4px] border-2 p-2">
          <textarea
            id="ask-input"
            rows={3}
            disabled
            placeholder={t("placeholder")}
            className="placeholder:text-muted min-h-20 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none"
          />
          <Button type="submit" disabled>
            {t("send")}
          </Button>
        </div>
        <p id="ask-note" className="text-warn text-xs font-medium">
          {t("unavailable")}
        </p>
        <p className="text-muted text-xs">{t("disclaimer")}</p>
      </form>
    </div>
  );
}
