/**
 * ARLIS titles are upper-case and carry the state name ("ՀՀ ՔԱՂԱՔԱՑԻԱԿԱՆ ՕՐԵՆՍԳԻՐՔ",
 * "ГРАЖДАНСКИЙ КОДЕКС РЕСПУБЛИКИ АРМЕНИЯ"). For compact tiles we drop the state name and
 * use sentence case. Full titles are shown unchanged everywhere else.
 */
const STATE = [
  /^ՀՀ\s+/u,
  /^ՀԱՅԱՍՏԱՆԻ\s+ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ\s+/u,
  /^ЗАКОН\s+РА\s+(?=.*КОДЕКС)/u,
  /\s+РЕСПУБЛИКИ\s+АРМЕНИЯ(?=\s|$)/u,
  /\s+РА(?=\s|$)/u,
  /\s+КОНСТИТУЦИОННЫЙ\s+ЗАКОН$/u,
  /\s+OF\s+THE\s+REPUBLIC\s+OF\s+ARMENIA$/u,
  /^THE\s+/u,
];

export function shortTitle(title: string): string {
  let s = title.trim();
  for (const re of STATE) s = s.replace(re, "");
  if (s !== s.toUpperCase()) return s;
  const lower = s.toLocaleLowerCase();
  return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
}
