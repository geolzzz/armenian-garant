// Monitoring (step 14): which changes a reader's subscriptions catch. No imports: the tests run it
// with Node, and the Telegram bot (bots/telegram/subscriptions.py) applies the same rules.
//
// A subscription is kept by base act id (the act as such), not by the id of an edition, so that it
// survives the next edition: "follow article 15 of the Civil Code" stays article 15 of the Code.

export type Lang = "hy" | "ru" | "en";

export type MonitorKind =
  | "amended"
  | "new_act"
  | "lost_force"
  | "in_force_soon"
  | "stops_soon"
  | "decision";

export interface MonitorArticle {
  number: string;
  change: "amended" | "added" | "repealed" | "in_force" | "lost_force";
  title: string;
}

export interface MonitorItem {
  id: string;
  kind: MonitorKind;
  date: string;
  base_id?: number;
  act_id?: number;
  from_act_id?: number;
  /** Both editions are in the store: the site can compare them (step 08). */
  compare?: boolean;
  title?: string;
  number?: string | null;
  type?: string;
  changing_acts?: string[];
  articles?: MonitorArticle[];
  /** Decisions: the acts and articles they cite. */
  cited?: { base_id: number; articles: string[] }[];
  decision_id?: string;
  court?: string;
  chamber?: string | null;
  case_number?: string | null;
  positions?: number;
  spheres: string[];
  summary?: Record<Lang, string | null> | null;
  /** Written by the model and passed the checks (norm markers, numbers, language). */
  summary_ai?: boolean;
  importance: number;
  urgent: boolean;
}

export interface MonitorRun {
  from: string;
  to: string;
  items: MonitorItem[];
}

export interface Follows {
  spheres: string[];
  acts: number[];
  /** "{base_id}:art{N}" */
  norms: string[];
}

export const NO_FOLLOWS: Follows = { spheres: [], acts: [], norms: [] };

export const normKey = (baseId: number, article: string) =>
  `${baseId}:art${article}`;

/** Why a change concerns the reader: the first matching subscription, or null. */
export function matchOf(
  item: MonitorItem,
  f: Follows,
): { by: "norm" | "act" | "sphere"; value: string } | null {
  const touched: [number, string[]][] = [];
  if (item.base_id != null)
    touched.push([item.base_id, (item.articles ?? []).map((a) => a.number)]);
  for (const c of item.cited ?? []) touched.push([c.base_id, c.articles]);
  for (const [base, arts] of touched)
    for (const n of arts)
      if (f.norms.includes(normKey(base, n)))
        return { by: "norm", value: normKey(base, n) };
  for (const [base] of touched)
    if (f.acts.includes(base)) return { by: "act", value: String(base) };
  const s = item.spheres.find((x) => f.spheres.includes(x));
  return s ? { by: "sphere", value: s } : null;
}

export const followsAny = (f: Follows) =>
  f.spheres.length + f.acts.length + f.norms.length > 0;
