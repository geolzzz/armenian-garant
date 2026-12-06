// Normalised law titles: the same key as scripts/build_refs.py (title_key), so that a quoted
// title inside a text («Սնանկության մասին», «О банкротстве») finds the act.
const PREFIXES = [
  "հհ օրենքը ",
  "հայաստանի հանրապետության օրենքը ",
  "закон ра ",
  "закон республики армения ",
  "law of the republic of armenia ",
  "law of the ra ",
  "ra law ",
];

export function titleKey(title: string): string {
  let s = title
    .normalize("NFC")
    .toLowerCase()
    .replace(/և/g, "եվ")
    .replace(/եւ/g, "եվ")
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}_]+/gu, " ")
    .trim();
  for (const p of PREFIXES)
    if (s.startsWith(p)) {
      s = s.slice(p.length);
      break;
    }
  return s;
}
