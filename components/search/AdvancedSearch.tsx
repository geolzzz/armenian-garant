"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import type { ActFacets } from "@/lib/data/types";
import type { MatchMode, SearchParams } from "@/lib/search/engine";
import { queryStringOf } from "@/lib/search/params";
import Button from "../ui/Button";
import { Field, Input, Select } from "../ui/Field";
import { cn } from "../ui/cn";

/**
 * Advanced search as a form that writes the same query the single line understands, and shows
 * it ("Query: ГК ст. 15 …"), so people learn they could have typed it directly.
 */
export default function AdvancedSearch({
  value,
  facets,
  open: initiallyOpen,
}: {
  value: SearchParams;
  facets: ActFacets;
  open: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale();
  // The article prefix is written the way the single-line search reads it.
  const artWord = locale === "hy" ? "հոդված" : locale === "ru" ? "ст." : "art.";
  const [open, setOpen] = useState(initiallyOpen);
  const [words, setWords] = useState(value.q);
  const [actNumber, setActNumber] = useState("");
  const [article, setArticle] = useState("");
  const [mode, setMode] = useState<MatchMode>(value.mode ?? "auto");
  const [scope, setScope] = useState<"all" | "titles">(value.scope ?? "all");
  const [type, setType] = useState(value.type ?? "");
  const [status, setStatus] = useState(value.status ?? "");
  const [organ, setOrgan] = useState(value.organ ?? "");
  const [from, setFrom] = useState(
    value.yearFrom ? String(value.yearFrom) : "",
  );
  const [to, setTo] = useState(value.yearTo ? String(value.yearTo) : "");
  const [lang, setLang] = useState(value.lang ?? "");

  const composed = [
    actNumber.trim(),
    article.trim() && `${artWord} ${article.trim()}`,
    words.trim(),
  ]
    .filter(Boolean)
    .join(" ");
  const label = (ns: "ActType" | "ActStatus" | "Organ", key: string) =>
    t.has(`${ns}.${key}` as never) ? t(`${ns}.${key}` as never) : key;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const qs = queryStringOf({
      q: composed,
      mode,
      scope,
      type: type || undefined,
      status: status || undefined,
      organ: organ || undefined,
      yearFrom: Number(from) || undefined,
      yearTo: Number(to) || undefined,
      lang: (lang || undefined) as SearchParams["lang"],
      actId: value.actId,
    });
    router.push(`/search?${qs}`);
  }

  const modes: [MatchMode, string][] = [
    ["auto", t("Search.modeAuto")],
    ["all", t("Search.modeAll")],
    ["any", t("Search.modeAny")],
    ["phrase", t("Search.modePhrase")],
  ];

  return (
    <div className="border-border border-b">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="advanced-search"
        onClick={() => setOpen((o) => !o)}
        className="text-primary flex items-center gap-2 py-3 text-sm font-semibold"
      >
        <span
          aria-hidden
          className={cn(
            "inline-block transition-transform",
            open && "rotate-90",
          )}
        >
          ▸
        </span>
        {t("Search.advanced")}
      </button>
      {open && (
        <form
          id="advanced-search"
          onSubmit={submit}
          className="flex flex-col gap-5 pb-6"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_12rem_8rem]">
            <Field label={t("Search.words")} htmlFor="adv-words">
              <Input
                id="adv-words"
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
            </Field>
            <Field label={t("Search.actNumber")} htmlFor="adv-number">
              <Input
                id="adv-number"
                placeholder="ՀՕ-124-Ն"
                value={actNumber}
                onChange={(e) => setActNumber(e.target.value)}
              />
            </Field>
            <Field label={t("Search.article")} htmlFor="adv-article">
              <Input
                id="adv-article"
                inputMode="decimal"
                placeholder="15"
                value={article}
                onChange={(e) => setArticle(e.target.value)}
              />
            </Field>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">
              {t("Search.matchMode")}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {modes.map(([m, l]) => (
                <label
                  key={m}
                  className={cn(
                    "cursor-pointer rounded-[3px] border px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]",
                    mode === m
                      ? "bg-primary text-primary-fg border-primary"
                      : "border-border-strong hover:border-fg",
                  )}
                >
                  <input
                    type="radio"
                    name="mode"
                    value={m}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                    className="sr-only"
                  />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">
              {t("Search.where")}
            </legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {(["all", "titles"] as const).map((s) => (
                <label
                  key={s}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === s}
                    onChange={() => setScope(s)}
                    className="accent-[var(--primary)]"
                  />
                  {s === "all" ? t("Search.whereAll") : t("Search.whereTitles")}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
            <Field
              label={t("Acts.type")}
              htmlFor="adv-type"
              className="col-span-1 md:col-span-1"
            >
              <Select
                id="adv-type"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                <option value="">{t("Common.all")}</option>
                {facets.types.map((x) => (
                  <option key={x} value={x}>
                    {label("ActType", x)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("Acts.status")} htmlFor="adv-status">
              <Select
                id="adv-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{t("Common.all")}</option>
                {facets.statuses.map((x) => (
                  <option key={x} value={x}>
                    {label("ActStatus", x)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={t("Acts.organ")}
              htmlFor="adv-organ"
              className="col-span-2 md:col-span-1"
            >
              <Select
                id="adv-organ"
                value={organ}
                onChange={(e) => setOrgan(e.target.value)}
              >
                <option value="">{t("Common.all")}</option>
                {facets.organs.map((x) => (
                  <option key={x} value={x}>
                    {label("Organ", x)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("Acts.yearFrom")} htmlFor="adv-from">
              <Input
                id="adv-from"
                inputMode="numeric"
                placeholder={String(facets.years?.min ?? "")}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field label={t("Acts.yearTo")} htmlFor="adv-to">
              <Input
                id="adv-to"
                inputMode="numeric"
                placeholder={String(facets.years?.max ?? "")}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
            <Field label={t("Search.docLang")} htmlFor="adv-lang">
              <Select
                id="adv-lang"
                value={lang}
                onChange={(e) => setLang(e.target.value)}
              >
                <option value="">{t("Search.anyLang")}</option>
                {(["hy", "ru", "en"] as const).map((l) => (
                  <option key={l} value={l}>
                    {t(`Lang.${l}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" size="lg" disabled={!composed}>
              {t("Search.apply")}
            </Button>
            {composed && (
              <p className="text-muted text-sm">
                {t("Search.queryPreview")}:{" "}
                <span className="text-fg font-medium">{composed}</span>
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
