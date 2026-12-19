// Citation of a norm with the act's requisites, in the document's language:
//   ru  "ч. 2 ст. 15 Гражданского кодекса РА от 05.05.1998 № ՀՕ-239"
//   hy  "ՀՀ քաղաքացիական օրենսգրքի 15-րդ հոդվածի 2-րդ մաս (ՀՕ-239, 05.05.1998)"
//   en  "part 2 of Article 15 of the Civil Code of the Republic of Armenia (ՀՕ-239, 05.05.1998)"
// Pure, used in the browser when a norm is copied.
import type { Lang } from "./data/types.ts";

export interface CiteAct {
  lang: Lang;
  title: string;
  number: string | null;
  adopted: string | null;
  /** Base act id, to name codes in the right case. */
  base: number | null;
  /** "old": the act calls parts "пункт/կետ" (Civil Code); "modern": "часть/մաս". */
  style: "old" | "modern";
}

export interface CiteNorm {
  article?: string;
  part?: string;
  point?: string;
  /** Paragraph of an act without articles (body-pN). */
  paragraph?: string;
}

const RU_CODES: Record<number, string> = {
  102510: "Конституции РА",
  29: "Гражданского кодекса РА",
  120057: "Гражданского процессуального кодекса РА",
  51: "Трудового кодекса РА",
  109017: "Налогового кодекса РА",
  153080: "Уголовного кодекса РА",
  154763: "Уголовно-процессуального кодекса РА",
  87705: "Административно-процессуального кодекса РА",
  20: "Кодекса РА об административных правонарушениях",
  49: "Семейного кодекса РА",
  39: "Земельного кодекса РА",
  41: "Водного кодекса РА",
  21354: "Лесного кодекса РА",
  72865: "Кодекса РА о недрах",
  119531: "Судебного кодекса РА",
  105967: "Избирательного кодекса РА",
  164938: "Уголовно-исполнительного кодекса РА",
};

const sentence = (s: string) => {
  const low = s
    .toLocaleLowerCase()
    .replace(/(?<!\p{L})(ра|հհ|ra)(?!\p{L})/gu, (m) => m.toLocaleUpperCase());
  return low.charAt(0).toLocaleUpperCase() + low.slice(1);
};
const titleCase = (s: string) =>
  s
    .toLocaleLowerCase()
    .replace(
      /(^|\s)(\p{L})/gu,
      (m, sp: string, c: string) => sp + c.toLocaleUpperCase(),
    )
    .replace(/\s(Of|The|On|And|In|For|To)(?=\s)/g, (m) => m.toLowerCase());

const date = (iso: string | null) =>
  iso ? iso.split("-").reverse().join(".") : "";

/** The act's name in the case a citation needs (genitive in ru and hy). */
export function actInCitation(act: CiteAct): string {
  const t = act.title.trim();
  if (act.lang === "ru") {
    if (act.base && RU_CODES[act.base]) return RU_CODES[act.base];
    const law = t.match(/^ЗАКОН\s+(?:РА|РЕСПУБЛИКИ\s+АРМЕНИЯ)\s+(.+)$/i);
    if (law) return `Закона РА «${sentence(law[1])}»`;
    const code = t.match(
      /^(?:ЗАКОН\s+РА\s+)?(.+?)\s+КОДЕКС\s+(?:РА|РЕСПУБЛИКИ\s+АРМЕНИЯ)$/i,
    );
    if (code)
      return `${sentence(code[1])
        .replace(/(ий|ый|ой)(?=\s|$)/g, "ого")
        .replace(/(ая)(?=\s|$)/g, "ой")} кодекса РА`;
    return `документа «${sentence(t)}»`;
  }
  if (act.lang === "hy") {
    const lower = t.toLocaleLowerCase().replace(/^հհ\s+/, "ՀՀ ");
    if (/սահմանադրություն$/.test(lower)) return "ՀՀ Սահմանադրության";
    const code = lower.match(/^(ՀՀ\s+)?(.+?)\s+օրենսգիրք$/);
    if (code) return `${code[1] ?? ""}${code[2]} օրենսգրքի`;
    const law = lower.match(/^ՀՀ\s+օրենքը\s+(.+)$/);
    if (law) return `«${sentence(law[1])}» ՀՀ օրենքի`;
    return `«${sentence(t)}»-ի`;
  }
  const law = t.match(/^LAW OF THE REPUBLIC OF ARMENIA\s+(.+)$/i);
  if (law)
    return `the Law of the Republic of Armenia “${sentence(law[1]).replace(/^on /, "On ")}”`;
  return `the ${titleCase(t)}`;
}

const hyOrd = (n: string) => `${n}-${n === "1" ? "ին" : "րդ"}`;

/** "ч. 2 ст. 15", "15-րդ հոդվածի 2-րդ մաս", "part 2 of Article 15". */
export function normInCitation(
  n: CiteNorm,
  lang: Lang,
  style: CiteAct["style"],
): string {
  const old = style === "old";
  if (lang === "ru") {
    const bits: string[] = [];
    if (n.point) bits.push(`${old ? "подп." : "п."} ${n.point}`);
    if (n.part) bits.push(`${old ? "п." : "ч."} ${n.part}`);
    if (n.article) bits.push(`ст. ${n.article}`);
    if (n.paragraph) bits.push(`п. ${n.paragraph}`);
    return bits.join(" ");
  }
  if (lang === "hy") {
    if (n.paragraph) return `${hyOrd(n.paragraph)} կետ`;
    const levels: [string | undefined, string][] = [
      [n.article, "հոդված"],
      [n.part, old ? "կետ" : "մաս"],
      [n.point, old ? "ենթակետ" : "կետ"],
    ];
    const present = levels.filter(([v]) => v) as [string, string][];
    return present
      .map(
        ([v, w], i) => `${hyOrd(v)} ${w}${i < present.length - 1 ? "ի" : ""}`,
      )
      .join(" ");
  }
  const bits: string[] = [];
  if (n.point) bits.push(`${old ? "sub-point" : "point"} ${n.point}`);
  if (n.part) bits.push(`${old ? "point" : "part"} ${n.part}`);
  if (n.article) bits.push(`Article ${n.article}`);
  if (n.paragraph) bits.push(`paragraph ${n.paragraph}`);
  return bits.join(" of ");
}

/** Full reference: norm, act, number and date. */
export function citation(n: CiteNorm, act: CiteAct): string {
  const norm = normInCitation(n, act.lang, act.style);
  const name = actInCitation(act);
  const req = [act.number, date(act.adopted)].filter(Boolean);
  if (act.lang === "ru") {
    const tail = [
      act.adopted && `от ${date(act.adopted)}`,
      act.number && `№ ${act.number.replace(/^N\s*/i, "")}`,
    ]
      .filter(Boolean)
      .join(" ");
    return [norm, name, tail].filter(Boolean).join(" ");
  }
  if (act.lang === "hy")
    return `${name} ${norm}${req.length ? ` (${req.join(", ")})` : ""}`.trim();
  return `${norm ? `${norm} of ` : ""}${name}${req.length ? ` (${req.join(", ")})` : ""}`;
}

/** Parses a norm anchor: art-15-p2-pt3, body-p4. */
export function normFromAnchor(anchor: string): CiteNorm | null {
  const a = anchor.match(/^art-([\d.]+)(?:-p([\d.]+))?(?:-pt([^-]+))?$/);
  if (a) return { article: a[1], part: a[2], point: a[3] };
  const b = anchor.match(/^body-p([\d.]+)$/);
  return b ? { paragraph: b[1] } : null;
}

/**
 * Short label of a norm in the interface language (fix-review-01, B4):
 *   ru "ст. 180, ч. 1, п. 3"   en "Article 180(1)(3)"   hy "հոդված 180, մաս 1, կետ 3".
 * The article number keeps its dots (109.1 is an article inserted after 109); part and point are
 * separate fields, never joined into "180.1.3".
 */
export function normShort(n: CiteNorm, lang: Lang): string {
  if (!n.article) return n.paragraph ? (lang === "ru" ? `п. ${n.paragraph}` : lang === "hy" ? `կետ ${n.paragraph}` : `paragraph ${n.paragraph}`) : "";
  if (lang === "en")
    return `Article ${n.article}${n.part ? `(${n.part})` : ""}${n.point ? `(${n.point})` : ""}`;
  const w = lang === "ru" ? ["ст.", "ч.", "п."] : ["հոդված", "մաս", "կետ"];
  return [
    `${w[0]} ${n.article}`,
    n.part && `${w[1]} ${n.part}`,
    n.point && `${w[2]} ${n.point}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The same from a norm address "233594:art180:p1:pt3" (or its part "art180:p1:pt3"). */
export function addressShort(address: string, lang: Lang): string {
  const m = address.match(/art([^:]+)(?::p([^:]+))?(?::pt([^:]+))?/);
  return m ? normShort({ article: m[1], part: m[2], point: m[3] }, lang) : address;
}
