import "server-only";

import { getTranslations } from "next-intl/server";
import { shortTitle } from "@/components/titles";
import { getActList, getMonitoring, getSpheres } from "@/lib/data";
import type { Lang } from "@/lib/data/types";
import type { FeedRow } from "./MonitorFeed";

/** The newest monitoring run as the pages show it: titles in the reader's language, links. */
export async function monitorRows(lang: Lang) {
  const [tp, run, spheres, list] = await Promise.all([
    getTranslations("Practice"),
    getMonitoring(),
    getSpheres(),
    getActList({ limit: 1000 }),
  ]);
  const byBase = new Map(list.items.map((a) => [a.base_id ?? a.arlis_id, a]));
  const rows: FeedRow[] = run.items.map((it) => {
    if (it.kind === "decision")
      return {
        ...it,
        label: tp(it.court === "constitutional" ? "headingCc" : "headingCass", {
          number: it.case_number ?? "",
        }),
        href: `/practice/${it.decision_id}`,
      };
    const a = byBase.get(it.base_id!);
    return {
      ...it,
      label: shortTitle(a?.titles[lang] ?? it.title ?? ""),
      href: `/acts/${it.act_id}`,
      compareHref: it.compare
        ? `/acts/${it.act_id}/compare?from=${it.from_act_id}&to=${it.act_id}`
        : undefined,
    };
  });
  return {
    run: { from: run.from, to: run.to },
    rows,
    spheres,
    names: spheres.map((s) => [s.id, s.title[lang]] as [string, string]),
  };
}
