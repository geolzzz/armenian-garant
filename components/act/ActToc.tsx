// Table of contents built from the structure. Plain anchors: jumping within the page needs no JS.
import type { Lang, StructureNode } from "@/lib/data/types";
import { cn } from "../ui/cn";
import { nodeId, nodeLabel } from "./labels";

function Items({
  nodes,
  path,
  lang,
  depth,
}: {
  nodes: StructureNode[];
  path: string;
  lang: Lang;
  depth: number;
}) {
  return (
    <ul
      className={cn(
        "flex flex-col",
        depth > 0 && "border-border ml-2 border-l pl-2",
      )}
    >
      {nodes.map((n, i) => {
        const p = `${path}.${i}`.replace(/^\./, "");
        const article = n.kind === "article";
        return (
          <li key={`${n.kind}-${n.number}-${i}`}>
            <a
              href={`#${nodeId(n, p)}`}
              className={cn(
                "hover:bg-surface-2 hover:text-fg block rounded-[3px] px-2 py-1 text-[13px] leading-snug",
                article ? "text-muted" : "text-fg mt-1 font-medium",
                n.status === "repealed" && "line-through opacity-60",
              )}
            >
              <span className={cn(article && "text-primary font-medium")}>
                {nodeLabel(n, lang)}
              </span>
              {n.title && (
                <span
                  className={
                    article ? "" : "block text-xs font-normal opacity-80"
                  }
                >
                  {" "}
                  {n.title}
                </span>
              )}
            </a>
            {n.children && n.children.length > 0 && (
              <Items
                nodes={n.children}
                path={p}
                lang={lang}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function ActToc({
  structure,
  lang,
}: {
  structure: StructureNode[];
  lang: Lang;
}) {
  return (
    <nav lang={lang}>
      <Items nodes={structure} path="" lang={lang} depth={0} />
    </nav>
  );
}
