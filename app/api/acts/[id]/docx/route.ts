import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { actDocx } from "@/lib/act-docx";
import { getActOrEdition } from "@/lib/data";
import en from "@/messages/en.json";
import hy from "@/messages/hy.json";
import ru from "@/messages/ru.json";

const d = (iso?: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join(".") : "";
const fill = (s: string, v: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** The act as a .docx file, labelled in the interface language. */
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/acts/[id]/docx">,
) {
  const { id } = await ctx.params;
  const asked = request.nextUrl.searchParams.get("locale");
  const locale =
    routing.locales.find((l) => l === asked) ?? routing.defaultLocale;
  const act = await getActOrEdition(Number(id));
  if (!act) return new Response("Not found", { status: 404 });

  // next-intl's request config reads root params, which route handlers cannot use yet.
  const m = { hy, ru, en }[locale];
  const types = m.ActType as Record<string, string>;
  const organs = m.Organ as Record<string, string>;
  const organ = act.organs?.enacted_by;
  const requisites: [string, string][] = [
    [
      m.Acts.type,
      [types[act.type] ?? act.type, act.number].filter(Boolean).join(", "),
    ],
    ...(organ
      ? [[m.Acts.organ, organs[organ] ?? organ] as [string, string]]
      : []),
    ...(act.dates.adopted
      ? [[m.Act.adopted, d(act.dates.adopted)] as [string, string]]
      : []),
    ...(act.dates.signed
      ? [[m.Act.signed, d(act.dates.signed)] as [string, string]]
      : []),
    ...(act.dates.in_force
      ? [[m.Act.inForce, d(act.dates.in_force)] as [string, string]]
      : []),
    ...(act.dates.lost_force
      ? [[m.Act.lostForce, d(act.dates.lost_force)] as [string, string]]
      : []),
    ...(act.edition_valid?.from
      ? [
          [
            m.Act.edition,
            fill(m.Act.editionFrom, { from: d(act.edition_valid.from) }),
          ] as [string, string],
        ]
      : []),
  ];
  const translation =
    act.lang === "hy"
      ? ""
      : ` ${act.translation_outdated ? m.Translation.outdated : act.translation_official === true ? m.Translation.official : act.translation_official === false ? m.Translation.unofficial : m.Translation.unknown}.`;
  const buf = await actDocx(act, {
    requisites,
    source: `${act.source_url} — ${fill(m.Act.fetched, { date: d(act.fetched_at) })}`,
    note: `${m.Site.sourceNote}${translation}`,
    annexes: m.Act.annexes,
    repealed: m.Act.repealed,
  });
  const name = `${(act.number || `act-${act.arlis_id}`).replace(/[^\p{L}\p{N}-]+/gu, "_")}.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="act-${act.arlis_id}.docx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "public, max-age=3600",
    },
  });
}
