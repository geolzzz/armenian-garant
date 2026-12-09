import type { Lang, Part, StructureNode } from "@/lib/data/types";
import { nodeLabel } from "./labels";

function Parts({ parts }: { parts: Part[] }) {
  return (
    <div className="flex flex-col gap-2.5">
      {parts.map((p) => (
        <div key={p.number}>
          <p className="whitespace-pre-line">
            {p.numbered !== false && (
              <span className="text-primary mr-1.5 font-semibold">
                {p.number}.
              </span>
            )}
            {p.text}
          </p>
          {!!p.points?.length && (
            <ol className="mt-1.5 flex list-none flex-col gap-1 pl-4">
              {p.points.map((pt) => (
                <li key={pt.number}>
                  <span className="text-primary mr-1.5 font-medium">
                    {pt.number})
                  </span>
                  <span className="whitespace-pre-line">{pt.text}</span>
                  {!!pt.subpoints?.length && (
                    <ol className="mt-1 flex list-none flex-col gap-1 pl-4">
                      {pt.subpoints.map((sp) => (
                        <li key={sp.number}>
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

/** One article in one column of the side-by-side view. */
export default function ParallelArticle({
  node,
  lang,
}: {
  node: StructureNode;
  lang: Lang;
}) {
  return (
    <div
      lang={lang}
      className="prose-law min-w-0 text-[15.5px] leading-relaxed"
    >
      <p className="text-primary num mb-0.5 font-sans text-sm font-semibold">
        {nodeLabel(node, lang)}
      </p>
      <h3 className="mb-2 font-sans text-[16px] leading-snug font-semibold">
        {node.title}
      </h3>
      {node.intro?.map((x, i) => (
        <p key={i} className="mb-2 whitespace-pre-line">
          {x}
        </p>
      ))}
      {!!node.parts?.length && <Parts parts={node.parts} />}
      {!!node.notes?.length && (
        <div className="text-muted mt-2 flex flex-col gap-0.5 font-sans text-xs">
          {node.notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </div>
      )}
    </div>
  );
}
