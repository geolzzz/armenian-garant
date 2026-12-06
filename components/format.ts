/**
 * Dates in the interface language, built by hand rather than with Intl.
 *
 * Browsers do not all carry Armenian locale data: Chromium formats `hy` as en-US ("05/05/1998",
 * "May 5, 1998"), while Node gives "05.05.1998". A date rendered on the server and again in the
 * browser then differs, React throws a hydration error, and the Armenian page shows English
 * dates. The same text on both sides, whatever the browser, comes only from formatting it here.
 * All dates are calendar dates of the source (UTC), never shifted to a time zone.
 */

type Lang = "hy" | "ru" | "en";

const MONTHS: Record<Lang, string[]> = {
  // genitive: "05 մայիսի", "5 мая"
  hy: [
    "հունվարի",
    "փետրվարի",
    "մարտի",
    "ապրիլի",
    "մայիսի",
    "հունիսի",
    "հուլիսի",
    "օգոստոսի",
    "սեպտեմբերի",
    "հոկտեմբերի",
    "նոյեմբերի",
    "դեկտեմբերի",
  ],
  ru: [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ],
  en: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
};

function lang(locale: string): Lang {
  return locale === "ru" || locale === "en" ? locale : "hy";
}

function parts(date: string | Date): [number, number, number] | null {
  if (typeof date === "string") {
    const m = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    date = new Date(date);
  }
  if (Number.isNaN(date.getTime())) return null;
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A short date: "05.05.1998" (hy, ru), "05/05/1998" (en). */
export function formatDate(
  locale: string,
  iso: string | null | undefined,
): string {
  const p = iso ? parts(iso) : null;
  if (!p) return "";
  const [y, m, d] = p;
  return lang(locale) === "en"
    ? `${pad(m)}/${pad(d)}/${y}`
    : `${pad(d)}.${pad(m)}.${y}`;
}

/**
 * A date written out in full for running text: "03 դեկտեմբերի, 2026 թվականի",
 * "3 декабря 2026 года", "December 3, 2026". The full word, not the abbreviation "г." / "թ.",
 * so that a sentence's full stop is not doubled ("2026 г..", fix-review-01 B7).
 */
export function longDate(
  locale: string,
  date: string | Date | null | undefined,
): string {
  const p = date ? parts(date) : null;
  if (!p) return "";
  const [y, m, d] = p;
  const l = lang(locale);
  const month = MONTHS[l][m - 1];
  if (l === "hy") return `${pad(d)} ${month}, ${y} թվականի`;
  if (l === "ru") return `${d} ${month} ${y} года`;
  return `${month} ${d}, ${y}`;
}

/** A moment in the reader's own time zone (the journal of visits): "05.05.1998, 14:07". */
export function formatDateTime(locale: string, iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  const local = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  return `${formatDate(locale, local)}, ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}
