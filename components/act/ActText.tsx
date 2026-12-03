// Full text of an act: preamble, structure (sections → chapters → articles → parts → points),
// top-level parts and annexes. Server-rendered; anchors follow the norm address.
import { useTranslations } from "next-intl";
import type { Act, Part, StructureNode } from "@/lib/data/types";
import Badge from "../ui/Badge";
import { nodeId, nodeLabel } from "./labels";

function Parts({ parts, prefix }: { parts: Part[]; prefix: string }) {
  return (
    <div className="flex flex-col gap-3">
      {parts.map((p, i) => (
        <div
          key={`${p.number}-${i}`}
          id={`${prefix}-p${p.number}`}
          className="scroll-mt-24"
        >
          <p className="whitespace-pre-line">
            {p.numbered !== false && (
              <span className="text-primary mr-1.5 font-semibold">
                {p.number}.
              </span>
            )}
            {p.text}
          </p>
          {p.points && p.points.length > 0 && (
            <ol className="mt-2 flex list-none flex-col gap-1.5 pl-4 sm:pl-6">
              {p.points.map((pt, j) => (
                <li
                  key={`${pt.number}-${j}`}
                  id={`${prefix}-p${p.number}-pt${pt.number}`}
                  className="scroll-mt-24"
                >
                  <span className="text-primary mr-1.5 font-medium">
                    {pt.number})
                  </span>
                  <span className="whitespace-pre-line">{pt.text}</span>
                  {pt.subpoints && pt.subpoints.length > 0 && (
                    <ol className="mt-1.5 flex list-none flex-col gap-1 pl-4 sm:pl-6">
                      {pt.subpoints.map((sp, k) => (
                        <li key={`${sp.number}-${k}`}>
                          <span className="text-primary mr-1.5">
                            {sp.number})
                          </span>
                          <span className="whitespace-pre-line">{sp.text}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}

function Node({
  node,
  path,
  act,
}: {
  node: StructureNode;
  path: string;
  act: Act;
}) {
  const t = useTranslations("Act");
  const id = nodeId(node, path);
  const label = nodeLabel(node, act.lang);

  if (node.kind === "article") {
    return (
      <article
        id={id}
        aria-labelledby={`${id}-h`}
        className="scroll-mt-24 py-5 md:grid md:grid-cols-[6.5rem_minmax(0,1fr)] md:gap-x-6"
      >
        <a
          href={`#${id}`}
          className="text-primary num mb-1 block font-sans text-sm font-semibold hover:underline md:mb-0 md:pt-1 md:text-right"
        >
          {label}
        </a>
        <div className="min-w-0">
          <h4
            id={`${id}-h`}
            className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-sans text-[17px] leading-snug"
          >
            <span className="font-semibold">{node.title}</span>
            {node.status === "repealed" && (
              <Badge tone="danger">{t("repealed")}</Badge>
            )}
          </h4>
          {node.intro?.map((x, i) => (
            <p key={i} className="mb-2 whitespace-pre-line">
              {x}
            </p>
          ))}
          {node.parts && node.parts.length > 0 && (
            <Parts parts={node.parts} prefix={id} />
          )}
          {node.notes && node.notes.length > 0 && (
            <div className="text-muted mt-3 flex flex-col gap-0.5 font-sans text-xs">
              {node.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </div>
          )}
        </div>
      </article>
    );
  }

  const Heading = node.kind === "section" ? "h2" : "h3";
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24">
      <Heading
        id={`${id}-h`}
        className={
          node.kind === "section"
            ? "border-fg mt-10 mb-2 border-y-2 py-3 font-sans md:ml-[7.5rem]"
            : "border-border mt-8 mb-1 border-b pb-2 font-sans md:ml-[7.5rem]"
        }
      >
        <span className="text-muted block text-sm font-medium">{label}</span>
        <span className="display block text-xl">{node.title}</span>
      </Heading>
      {node.intro?.map((x, i) => (
        <p
          key={i}
          className="text-muted my-2 text-sm whitespace-pre-line md:ml-[7.5rem]"
        >
          {x}
        </p>
      ))}
      {node.children?.map((c, i) => (
        <Node
          key={`${c.kind}-${c.number}-${i}`}
          node={c}
          path={`${path}.${i}`}
          act={act}
        />
      ))}
    </section>
  );
}

export default function ActText({ act }: { act: Act }) {
  const t = useTranslations("Act");
  const empty =
    act.structure.length === 0 &&
    act.parts.length === 0 &&
    act.annexes.length === 0;

  return (
    <div lang={act.lang} className="prose-law">
      {act.preamble.length > 0 && (
        <div className="text-muted mb-4 flex flex-col gap-1 text-sm md:ml-[7.5rem]">
          {act.preamble.map((x, i) => (
            <p key={i} className="whitespace-pre-line">
              {x}
            </p>
          ))}
        </div>
      )}
      {act.structure.map((n, i) => (
        <Node
          key={`${n.kind}-${n.number}-${i}`}
          node={n}
          path={String(i)}
          act={act}
        />
      ))}
      {act.parts.length > 0 && <Parts parts={act.parts} prefix="body" />}
      {act.annexes.length > 0 && (
        <section
          aria-labelledby="annexes-h"
          className="border-border mt-10 border-t pt-6"
        >
          <h2 id="annexes-h" className="mb-4 font-sans text-lg font-semibold">
            {t("annexes")}
          </h2>
          {act.annexes.map((a, i) => (
            <div key={i} id={`annex-${i + 1}`} className="mb-6 scroll-mt-24">
              <h3 className="mb-2 font-sans font-semibold">{a.title}</h3>
              <p className="whitespace-pre-line">{a.text}</p>
            </div>
          ))}
        </section>
      )}
      {empty && <p className="text-muted font-sans">{t("noText")}</p>}
    </div>
  );
}
