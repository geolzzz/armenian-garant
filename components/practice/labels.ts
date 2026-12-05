import type { DecisionListItem, LegalPosition } from "@/lib/data/types";

/** The topic in the reader's language (B5), falling back to Russian, then Armenian. */
export function topicOf(d: DecisionListItem, locale: string): string | null {
  if (locale === "hy") return d.topic_hy ?? d.topic_ru ?? null;
  if (locale === "en") return d.topic_en ?? d.topic_ru ?? d.topic_hy ?? null;
  return d.topic_ru ?? d.topic_hy ?? null;
}

/** Language of topicOf's result. */
export function topicLang(d: DecisionListItem, locale: string): "hy" | "ru" | "en" {
  if (locale === "hy") return d.topic_hy ? "hy" : "ru";
  if (locale === "en" && d.topic_en) return "en";
  return d.topic_ru ? "ru" : "hy";
}

export function positionText(p: LegalPosition, locale: string): string {
  return (locale === "hy" ? p.hy : p.ru) || p.hy || p.ru;
}

/** Language of positionText's result. */
export function positionLang(locale: string): "hy" | "ru" {
  return locale === "hy" ? "hy" : "ru";
}
