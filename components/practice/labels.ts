import type { DecisionListItem, LegalPosition } from "@/lib/data/types";

/** The topic and positions in the reader's language: Russian for ru and en, Armenian for hy. */
export function topicOf(d: DecisionListItem, locale: string): string | null {
  if (locale === "hy") return d.topic_hy ?? d.topic_ru;
  return d.topic_ru ?? d.topic_hy;
}

export function positionText(p: LegalPosition, locale: string): string {
  return (locale === "hy" ? p.hy : p.ru) || p.hy || p.ru;
}

/** Language of positionText's result. */
export function positionLang(locale: string): "hy" | "ru" {
  return locale === "hy" ? "hy" : "ru";
}
