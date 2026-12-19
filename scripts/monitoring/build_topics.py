"""Spheres of monitoring -> lib/monitoring/topics.json (step 14.1).

For every Armenian act of the working set the model gets the act's title and its chapters (title
and article range) and answers which spheres the whole act belongs to and, for an act that spans
several spheres (the Civil Code, the Code of Administrative Offences), which spheres each chapter
belongs to. The answer is checked: unknown sphere ids and chapter numbers are dropped, an act
with no sphere is listed in the report. The result is marked "reviewed": false: an editor checks
it (the prompt of step 14 asks to "put it up for review").

Sphere keys are base_id (the act as such), so that a new edition stays in its spheres; act_id is
the current edition, for links.

    NVIDIA_API_KEY=... LLM_MODEL=... python3 -m scripts.monitoring.build_topics [--workers 4]
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from scripts import llm
from scripts.monitoring.spheres import IDS, SPHERES

REPO = Path(__file__).resolve().parents[2]
ACTS = REPO / "public" / "data" / "acts"
OUT = REPO / "lib" / "monitoring" / "topics.json"
# Corrections by an editor, applied over the model's answer and kept across rebuilds:
# {"acts": {"<base_id>": {"spheres": [...], "chapters": false, "note": "..."}}}
EDITS = REPO / "lib" / "monitoring" / "topics_edits.json"

SYSTEM = """You sort Armenian legislation into practice areas for a legal monitoring service: a user subscribes to an area and is told when its laws change. A wrong area sends people news they do not need, a missing one hides news they need.

Areas (id: meaning):
{areas}

You get one act: its title, the article that states its subject (what the act regulates) and, for a code, its chapters with article ranges. Reply with JSON only:
{{"act": ["<area id>", ...], "why": "<one sentence for the editor>", "chapters": {{"<chapter no>": ["<area id>", ...]}}}}

- "act": the areas whose practitioners must know about any change of this act: what the act itself regulates, judged by its subject article, not by words in its title. One area as a rule, two only if the act regulates both in full. An act on the state's own bodies, officials or procedures belongs to "public" alone.
- "chapters": only for a code or the Constitution, and only for chapters that clearly belong to another area than "act" (in a code of administrative offences, the chapter on road traffic offences is "traffic", the one on tax offences "tax"). Leave it empty for every other act.
- Use only the ids above."""


def chapters(act: dict) -> list[dict]:
    """The lowest non-article nodes that hold articles, with their article numbers."""
    out = []

    def arts(n):
        if n["kind"] == "article":
            return [n.get("number")]
        return [a for c in n.get("children") or [] for a in arts(c)]

    def walk(nodes, trail):
        for n in nodes:
            if n["kind"] == "article":
                continue
            kids = n.get("children") or []
            title = " / ".join(trail + [n.get("title") or f"{n['kind']} {n.get('number')}"])
            if any(c["kind"] != "article" for c in kids):
                walk(kids, trail + [n.get("title") or ""])
            else:
                out.append({"title": title, "articles": [a for a in arts(n) if a]})

    walk(act.get("structure") or [], [])
    return out


def subject(act: dict) -> str:
    """The first articles of the act: they state its subject and the scope ("Օրենքի առարկան")."""
    out = []

    def walk(nodes):
        for n in nodes:
            if len(out) >= 2:
                return
            if n["kind"] == "article":
                text = " ".join([*(n.get("intro") or []), *(p.get("text") or "" for p in n.get("parts") or [])])
                out.append(f"Article {n.get('number')}. {n.get('title') or ''}: {text[:700]}")
            else:
                walk(n.get("children") or [])

    walk(act.get("structure") or [])
    if not out:
        out = [" ".join(p.get("text") or "" for p in (act.get("parts") or [])[:3])[:900]]
    return "\n".join(out)


def ask(act: dict) -> dict:
    code = act.get("type") in ("code", "constitution")
    ch = chapters(act) if code else []
    lines = [f"Title: {act['title']}", f"Type: {act.get('type')}", "Subject:", subject(act)]
    if ch:
        lines.append("Chapters:")
        for i, c in enumerate(ch, 1):
            a = c["articles"]
            lines.append(f"{i}. {c['title'][:160]} (articles {a[0]}–{a[-1]})" if a else f"{i}. {c['title'][:160]}")
    areas = "\n".join(f"- {i}: {en}" for i, _, _, en in SPHERES)
    res = llm.chat_json(SYSTEM.format(areas=areas), "\n".join(lines), max_tokens=6000)
    res = res if isinstance(res, dict) else {}
    whole = [s for s in res.get("act") or [] if s in IDS][:3]
    by_chapter = {}
    for k, v in (res.get("chapters") or {}).items():
        if str(k).isdigit() and 1 <= int(k) <= len(ch) and isinstance(v, list):
            extra = [s for s in v if s in IDS and s not in whole]
            if extra:
                by_chapter[int(k)] = extra
    return {"act": act, "whole": whole, "chapters": ch, "by_chapter": by_chapter,
            "why": res.get("why") if isinstance(res.get("why"), str) else ""}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    acts = [json.loads(p.read_text("utf-8")) for p in sorted(ACTS.glob("*.json"))]
    acts = [a for a in acts if a["lang"] == "hy"]
    with ThreadPoolExecutor(args.workers) as ex:
        results = list(ex.map(ask, acts))

    edits = json.loads(EDITS.read_text("utf-8")).get("acts", {}) if EDITS.exists() else {}
    edited = 0
    for r in results:
        e = edits.get(str(r["act"].get("base_id") or r["act"]["arlis_id"]))
        if e:
            edited += 1
            r["whole"] = [s for s in e.get("spheres", r["whole"]) if s in IDS]
            if e.get("chapters") is False:
                r["by_chapter"] = {}
            r["edited"] = e.get("note") or True
    spheres = {i: {"id": i, "title": {"hy": hy, "ru": ru, "en": en}, "acts": []} for i, hy, ru, en in SPHERES}
    unsorted = []
    for r in results:
        a = r["act"]
        ref = {"base_id": a.get("base_id") or a["arlis_id"], "act_id": a["arlis_id"], "title": a["title"],
               "why": r.get("why") or "", **({"edited": r["edited"]} if r.get("edited") else {})}
        for s in r["whole"]:
            spheres[s]["acts"].append({**ref, "articles": None})
        part: dict[str, list[str]] = {}
        for k, extra in r["by_chapter"].items():
            for s in extra:
                part.setdefault(s, []).extend(r["chapters"][k - 1]["articles"])
        for s, arts in part.items():
            spheres[s]["acts"].append({**ref, "articles": arts})
        if not r["whole"] and not part:
            unsorted.append(f"{a['arlis_id']} {a['title']}")
    for s in spheres.values():
        s["acts"].sort(key=lambda x: (x["articles"] is not None, x["title"]))
    out = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "model": llm.MODEL,
        "reviewed": False,
        "note": "Acts and chapters assigned to spheres by a model; to be checked by an editor.",
        "spheres": list(spheres.values()),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", "utf-8")
    for s in out["spheres"]:
        whole = sum(1 for a in s["acts"] if a["articles"] is None)
        print(f"{s['id']:12} acts {whole:3}  + parts of {len(s['acts']) - whole}", file=sys.stderr)
    print(f"acts without a sphere: {len(unsorted)}; edited by hand: {edited}", file=sys.stderr)
    for u in unsorted:
        print("  " + u, file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
