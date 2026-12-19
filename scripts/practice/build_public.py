"""The working set of court practice for the prototype (public/data/practice, committed).

    python3 -m scripts.practice.build_public

  index.json            every decision: court, chamber, number, date, title or topic, outcome,
                        the norms it cites (for filters). No names of parties.
  by_norm/{act}.json    article of a working-set act -> decisions citing it
  positions.json        decision id -> legal positions (AI, unreviewed) with their status
  acts.json             base id -> current working-set act or latest ARLIS document, title
  decisions/{id}.json   full decision (text, links, norms) for decisions with legal positions;
                        the rest are read from data/processed when it is there, and otherwise
                        the card links to the court's file.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PRACTICE = REPO / "data" / "processed" / "practice"
OUT = REPO / "public" / "data" / "practice"

# «X-Ի ԴԻՄՈՒՄԻ ՀԻՄԱՆ ՎՐԱ՝ …»: the applicant's name stays out of the working set and the search.
APPLICANT = re.compile(r"^.*?ԴԻՄՈՒՄ(?:Ի|ՆԵՐԻ)\s+ՀԻՄԱՆ\s+ՎՐԱ[՝`,]?\s*", re.S)


def act_names() -> dict[int, dict]:
    """Base id -> latest Armenian document and title in the dump (for norms outside the set)."""
    idx = json.loads((REPO / "data" / "processed" / "index.json").read_text("utf-8"))
    out: dict[int, dict] = {}
    for x in idx:
        if x.get("lang") != "hy":
            continue
        b = x["base_id"]
        if b not in out or x["id"] > out[b]["id"]:
            out[b] = {"id": x["id"], "title": x["title"], "number": x.get("number") or ""}
    return out


def load_topics() -> dict:
    p = PRACTICE / "topics.json"
    return json.loads(p.read_text("utf-8")) if p.exists() else {}


topics = load_topics()


def topic_fields(t: dict, pos: dict | None) -> dict:
    from scripts.practice.topics import clean
    if t.get("ru"):
        return {"topic_hy": t.get("hy"), "topic_ru": t["ru"], "topic_en": t.get("en"), "topic_auto": t.get("source")}
    if pos and pos.get("topic_ru"):
        return {"topic_hy": clean(pos.get("topic_hy") or "") or None, "topic_ru": clean(pos["topic_ru"]),
                "topic_en": None, "topic_auto": "ai"}
    return {"topic_hy": None, "topic_ru": None, "topic_en": None, "topic_auto": None}


def main() -> int:
    names = act_names()
    current = {
        x["base_id"]: x
        for x in json.loads((REPO / "public" / "data" / "index.json").read_text("utf-8"))
        if x["lang"] == "hy"
    }
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "decisions").mkdir(parents=True)
    (OUT / "by_norm").mkdir()
    index = []
    positions: dict[str, dict] = {}
    acts_used: dict[int, dict] = {}
    full = 0
    for src in ("cassation", "concourt"):
        for f in sorted((PRACTICE / src).glob("*.json"), key=lambda p: (len(p.stem), p.stem)):
            d = json.loads(f.read_text("utf-8"))
            pos_path = PRACTICE / "positions" / f"{d['id']}.json"
            pos = json.loads(pos_path.read_text("utf-8")) if pos_path.exists() else None
            title = d.get("title")
            if title:
                title = APPLICANT.sub("", title).strip() or title
            acts = {}
            for n in d.get("norms") or []:
                b = n["base"]
                if b not in acts:
                    cur = current.get(b)
                    nm = names.get(b) or {}
                    acts[b] = {
                        "act_id": cur["arlis_id"] if cur else None,
                        "arlis_id": cur["arlis_id"] if cur else nm.get("id"),
                        "title": cur["title"] if cur else nm.get("title"),
                        "number": cur.get("number") if cur else nm.get("number"),
                    }
            acts_used.update(acts)
            item = {
                "id": d["id"],
                "court": d["court"],
                "chamber": d.get("chamber"),
                "case_number": d.get("case_number"),
                "date": d.get("date"),
                "title": title,
                # B5: a one-line topic for every decision (scripts/practice/topics.py); the topic of
                # the positions run first. Both are machine-made: "topic_auto" marks the source.
                # B5: the one-line topic (up to 100 characters) first; the topic of the legal
                # positions (step 09, longer) only where there is none, cut at a word
                **topic_fields(topics.get(d["id"]) or {}, pos),
                "outcome": pos and pos.get("outcome"),
                "positions": len(pos["positions"]) if pos else 0,
                "addresses": [n["address"] for n in d.get("norms") or [] if n.get("address")][:40],
                "acts": [a["act_id"] for a in acts.values() if a["act_id"]],
                # The subject from the court's own card: the first tagged norms (no names there).
                "subject": "; ".join(
                    f"{t['act']}, {a.get('number') and 'Հոդված ' + a['number'] + '. '}{a.get('title') or ''}".strip(" ,.")
                    for t in (d.get("tagged") or [])[:1]
                    for a in t["articles"][:2]
                )
                or None,
                "has_text": bool(d.get("paragraphs")),
                "source_url": d["source_url"],
            }
            index.append(item)
            if pos and pos["positions"]:
                full += 1
                positions[d["id"]] = {
                    "positions": pos["positions"],
                    **{k: pos[k] for k in ("status", "model", "generated_at")},
                }
                doc = {k: v for k, v in d.items() if k not in ("parties", "api_url")}
                doc["title"] = title
                (OUT / "decisions" / f"{d['id']}.json").write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
    index.sort(key=lambda x: x.get("date") or "", reverse=True)
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")
    for f in (PRACTICE / "by_norm").glob("*.json"):
        shutil.copy(f, OUT / "by_norm" / f.name)
    (OUT / "positions.json").write_text(json.dumps(positions, ensure_ascii=False), "utf-8")
    (OUT / "acts.json").write_text(json.dumps(acts_used, ensure_ascii=False), "utf-8")
    print(f"{len(index)} decisions in the index, {full} with full text -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
