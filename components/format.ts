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
