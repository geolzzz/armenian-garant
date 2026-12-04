import type { useFormatter } from "next-intl";

/** Formats an ISO date ("1998-05-05") in the interface language, without time-zone shifts. */
export function formatDate(
  format: ReturnType<typeof useFormatter>,
  iso: string | null | undefined,
): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return format.dateTime(new Date(Date.UTC(y, (m || 1) - 1, d || 1)), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });
}

/**
 * A date written out in full for running text ("на 3 декабря 2026 года."). Intl ends the Russian
 * long date with the abbreviation "г.", which doubled the full stop of a sentence ("2026 г..",
 * fix-review-01 B7); the full word is used instead, in Armenian as well ("թ." before "։").
 */
export function longDate(
  format: ReturnType<typeof useFormatter>,
  date: string | Date | null | undefined,
): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : date) : date;
  return fixLongDate(format.dateTime(d, { dateStyle: "long", timeZone: "UTC" }));
}

/**
 * "3 декабря 2026 г." -> "3 декабря 2026 года", "03 դեկտեմբերի, 2026 թ." -> "03 դեկտեմբերի,
 * 2026 թվականի": the abbreviation's full stop met the sentence's ("г..", "թ.։").
 */
export function fixLongDate(s: string): string {
  return s.replace(/(\d{4})\s*г\.$/u, "$1 года").replace(/(\d{4})\s*թ\.$/u, "$1 թվականի");
}
