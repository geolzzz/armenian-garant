"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useProfile } from "@/lib/client/profile";
import { importanceFor, PROFILE_AUDIENCE, sortForProfile } from "@/lib/changes/rank";
import {
  CHANGE_PROFILES,
  type ChangeImportance,
  type ChangeProfile,
  type ExplainedChange,
  type ExplainedRow,
} from "@/lib/data/types";
import ChangeCard from "./ChangeCard";
import { TechnicalList } from "./TechnicalList";

const CODES = ["labour", "tax", "civil"] as const;
const RANK: Record<ChangeImportance, number> = { high: 3, medium: 2, low: 1 };

/**
 * Step 18: the feed of explained changes on /changes. Filters by who it concerns, code,
 * importance and date; ordered by importance for the profile chosen on the home page; technical
 * edits folded at the end.
 */
export default function ExplainedFeed({
  rows,
  cards,
}: {
  rows: ExplainedRow[];
  cards: Record<string, ExplainedChange>;
}) {
  const t = useTranslations("Explained");
  const tp = useTranslations("ChangeProfile");
  const profile = useProfile();
  const [who, setWho] = useState<ChangeProfile | "">("");
  const [code, setCode] = useState<string>("");
  const [imp, setImp] = useState<ChangeImportance | "">("");
  const [from, setFrom] = useState("");

  const { shown, technical } = useMemo(() => {
    const match = (r: ExplainedRow) =>
      (!code || r.code === code) && (!from || r.date >= from);
    const explained = rows.filter(
      (r) =>
        r.class !== "technical" &&
        cards[r.id] &&
        match(r) &&
        (!who || r.who?.some((w) => w.profile === who)) &&
        (!imp ||
          (who
            ? r.who?.some((w) => w.profile === who && w.importance === imp)
            : importanceFor(r, profile) === RANK[imp])),
    );
    return {
      shown: sortForProfile(explained, profile),
      technical: rows.filter((r) => r.class === "technical" && match(r)),
    };
  }, [rows, cards, code, from, who, imp, profile]);

  const audience = profile ? PROFILE_AUDIENCE[profile] : [];
  const profiles = [
    ...audience,
    ...CHANGE_PROFILES.filter((p) => !audience.includes(p)),
  ];
  const select = "border-border bg-bg border px-2 py-1 text-sm";

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted text-sm">{t("feedLead")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{t("filterProfile")}</span>
          <select className={select} value={who} onChange={(e) => setWho(e.target.value as ChangeProfile | "")}>
            <option value="">{t("all")}</option>
            {profiles.map((p) => (
              <option key={p} value={p}>
                {tp(p)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{t("filterCode")}</span>
          <select className={select} value={code} onChange={(e) => setCode(e.target.value)}>
            <option value="">{t("all")}</option>
            {CODES.map((c) => (
              <option key={c} value={c}>
                {t(`code_${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{t("filterImportance")}</span>
          <select className={select} value={imp} onChange={(e) => setImp(e.target.value as ChangeImportance | "")}>
            <option value="">{t("any")}</option>
            {(["high", "medium", "low"] as const).map((i) => (
              <option key={i} value={i}>
                {t(`importance_${i}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{t("filterFrom")}</span>
          <input type="date" className={select} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <p className="text-muted num pb-1 text-sm" aria-live="polite">
          {t("count", { count: shown.length })}
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="py-4">{t("empty")}</p>
      ) : (
        <ol className="flex flex-col">
          {shown.map((r) => (
            <li key={r.id} className="border-border border-t py-5 first:border-t-2 first:border-t-fg">
              <ChangeCard card={cards[r.id]} showAct headingLevel={2} />
            </li>
          ))}
        </ol>
      )}
      {technical.length > 0 && <TechnicalList rows={technical} showAct />}
    </div>
  );
}
