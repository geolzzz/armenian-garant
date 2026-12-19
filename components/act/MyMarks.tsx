"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { normFromAnchor } from "@/lib/cite";
import { useStore } from "@/lib/client/local-store";
import { cn } from "../ui/cn";
import { CloseIcon } from "../ui/icons";
import { ACT_LOADED } from "./ActChunks";
import { flash } from "./DocSearch";
import {
  EMPTY,
  getMarks,
  MARK_COLORS,
  markToRange,
  marksKey,
  rangeToMark,
  saveMarks,
  type Mark,
  type MarkColor,
} from "./marks";

/** Fired on window by the selection bar ("Mark" + colour) on a document page. */
export const ACT_MARK = "act:mark";

export const SWATCH: Record<MarkColor, string> = {
  yellow: "bg-[#ffe066]",
  green: "bg-[#9be3b0]",
  blue: "bg-[#a9c8ff]",
  pink: "bg-[#ffb3cd]",
  orange: "bg-[#ffc48a]",
  violet: "bg-[#d3b8ff]",
};

type HighlightRegistry = Map<string, unknown>;
declare const Highlight: { new (...ranges: Range[]): unknown } | undefined;

/** Paints the marks over the text (CSS Custom Highlight API: the markup is left as it is). */
function paint(marks: Mark[]) {
  const reg = (CSS as unknown as { highlights?: HighlightRegistry }).highlights;
  if (!reg || typeof Highlight === "undefined") return;
  for (const c of MARK_COLORS) {
    const ranges = marks
      .filter((m) => m.color === c)
      .map(markToRange)
      .filter((r): r is Range => !!r);
    if (ranges.length) reg.set(`mark-${c}`, new Highlight(...ranges));
    else reg.delete(`mark-${c}`);
  }
}

/**
 * Keeps the marks of an act painted and adds new ones from the selection bar. Renders nothing:
 * the list lives in the "My marks" tab (MarksList).
 */
export function MarksPainter({ actId }: { actId: number }) {
  const marks = useStore<Mark[]>(marksKey(actId), EMPTY);

  useEffect(() => {
    paint(marks);
    const again = () => paint(getMarks(actId));
    window.addEventListener(ACT_LOADED, again);
    return () => window.removeEventListener(ACT_LOADED, again);
  }, [marks, actId]);

  useEffect(() => {
    const onMark = (e: Event) => {
      const color = (e as CustomEvent<{ color: MarkColor }>).detail.color;
      const sel = window.getSelection();
      if (!sel?.rangeCount) return;
      const m = rangeToMark(sel.getRangeAt(0));
      if (!m) return;
      saveMarks(actId, [
        ...getMarks(actId),
        {
          ...m,
          id: crypto.randomUUID(),
          color,
          note: "",
          at: new Date().toISOString(),
        },
      ]);
      sel.removeAllRanges();
    };
    window.addEventListener(ACT_MARK, onMark);
    return () => {
      window.removeEventListener(ACT_MARK, onMark);
      paint([]);
    };
  }, [actId]);

  return null;
}

/** The "My marks" tab: every mark of the act with its place, note and a way to remove it. */
export function MarksList({ actId }: { actId: number }) {
  const t = useTranslations("Act");
  const marks = useStore<Mark[]>(marksKey(actId), EMPTY);

  const where = (anchor: string) => {
    const n = normFromAnchor(anchor);
    if (!n) return anchor;
    if (n.paragraph) return t("paragraphShort", { n: n.paragraph });
    return [
      n.article && t("article", { number: n.article }),
      n.part && t("partShort", { n: n.part }),
      n.point && t("pointShort", { n: n.point }),
    ]
      .filter(Boolean)
      .join(", ");
  };
  const update = (id: string, patch: Partial<Mark>) =>
    saveMarks(
      actId,
      getMarks(actId).map((m) => (m.id === id ? { ...m, ...patch } : m)),
    );

  if (!marks.length)
    return (
      <p className="text-muted px-2 py-3 text-[13px]">{t("marksEmpty")}</p>
    );
  return (
    <ul className="flex flex-col">
      {[...marks].reverse().map((m) => (
        <li
          key={m.id}
          className="border-border flex flex-col gap-1.5 border-b px-2 py-2.5"
        >
          <div className="flex items-start gap-2">
            <span
              aria-hidden
              className={cn(
                "mt-1 size-3 shrink-0 rounded-full",
                SWATCH[m.color],
              )}
            />
            <a
              href={`#${m.anchor}`}
              onClick={(e) => {
                const el = document.getElementById(m.anchor);
                if (!el) return;
                e.preventDefault();
                el.scrollIntoView({ block: "center" });
                history.replaceState(null, "", `#${m.anchor}`);
                flash(el);
              }}
              className="min-w-0 flex-1 text-[13px] leading-snug"
            >
              <span className="text-primary block font-medium">
                {where(m.anchor)}
              </span>
              <span className="line-clamp-3">{m.text}</span>
            </a>
            <button
              type="button"
              onClick={() =>
                saveMarks(
                  actId,
                  getMarks(actId).filter((x) => x.id !== m.id),
                )
              }
              aria-label={t("markDelete")}
              title={t("markDelete")}
              className="text-muted hover:text-fg -mr-1 rounded-[3px] p-1"
            >
              <CloseIcon className="size-3.5" />
            </button>
          </div>
          <div
            className="flex gap-1 pl-5"
            role="group"
            aria-label={t("markColor")}
          >
            {MARK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={m.color === c}
                aria-label={t(`color_${c}`)}
                onClick={() => update(m.id, { color: c })}
                className={cn(
                  "size-4 rounded-full border",
                  SWATCH[c],
                  m.color === c ? "border-fg" : "border-transparent",
                )}
              />
            ))}
          </div>
          <textarea
            defaultValue={m.note}
            onBlur={(e) =>
              e.target.value !== m.note &&
              update(m.id, { note: e.target.value })
            }
            placeholder={t("markNote")}
            aria-label={t("markNote")}
            rows={m.note ? 2 : 1}
            className="border-border bg-surface ml-5 rounded-[3px] border px-2 py-1 text-[13px]"
          />
        </li>
      ))}
    </ul>
  );
}
