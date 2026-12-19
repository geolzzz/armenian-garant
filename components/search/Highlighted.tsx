import type { Segment } from "@/lib/search/engine";

/** Text with search matches marked; the pieces come from the server, never as HTML. */
export default function Highlighted({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.hit ? (
          <mark
            key={i}
            className="text-fg rounded-[2px] bg-[color-mix(in_srgb,var(--focus)_38%,transparent)] px-0.5"
          >
            {s.t}
          </mark>
        ) : (
          <span key={i}>{s.t}</span>
        ),
      )}
    </>
  );
}
