"""A snapshot of the base for change detection (step 14.2).

A snapshot is what detect_changes.py compares: for every Armenian act of the working set the
edition in force, its status and the text of every article; and the court decisions known.

    python3 -m scripts.monitoring.snapshot                  # the base as it is now
    python3 -m scripts.monitoring.snapshot --date 2026-06-01 [--fetch]

With --date the snapshot is the base as it was on that day: for each act, the consolidated
edition in force then (act.editions), read from data/processed/acts; with --fetch an edition
missing there is downloaded from arlis.am (polite client: robots.txt, 1 request a second, our
User-Agent, cached in data/raw/http_cache). An edition that cannot be had keeps the act's
edition list but no texts ("texts": false): detect_changes then reports the new edition without
article details. Court decisions of a past date are those dated up to that day.

Writes data/monitoring/snapshots/{date}.json (not committed: it holds full texts).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ACTS = REPO / "public" / "data" / "acts"
PROCESSED = REPO / "data" / "processed" / "acts"
PRACTICE = REPO / "public" / "data" / "practice" / "index.json"
OUT = REPO / "data" / "monitoring" / "snapshots"


def articles(nodes):
    for n in nodes or []:
        if n.get("kind") == "article":
            yield n
        else:
            yield from articles(n.get("children"))


def article_text(a: dict) -> str:
    out = list(a.get("intro") or [])
    for p in a.get("parts") or []:
        out.append(p.get("text") or "")
        for pt in p.get("points") or []:
            out.append(f"{pt.get('number')}) {pt.get('text') or ''}")
            for sp in pt.get("subpoints") or []:
                out.append(f"{sp.get('number')}) {sp.get('text') or ''}")
    return "\n".join(x for x in out if x)


def act_record(act: dict, doc: dict | None, day: str, edition: dict | None) -> dict:
    """doc: the text of the edition in force on `day` (None if it cannot be had)."""
    src = doc or act
    rec = {
        "base_id": act.get("base_id") or act["arlis_id"],
        "act_id": (edition or {}).get("consolidated_id") or act["arlis_id"],
        "title": act["title"],
        "number": act.get("number"),
        "type": act.get("type"),
        "status": src.get("status"),
        "dates": src.get("dates"),
        "edition_date": (edition or {}).get("date") or (act.get("edition_valid") or {}).get("from"),
        "edition_valid": (doc or {}).get("edition_valid") if doc is not None else None,
        "editions": sorted(
            [{"date": e["date"], "changing_act": e.get("changing_act"), "changing_act_id": e.get("changing_act_id"),
              "consolidated_id": e.get("consolidated_id")}
             for e in act.get("editions") or [] if e.get("date") and e["date"] <= day],
            key=lambda e: e["date"]),
        "texts": doc is not None,
        "articles": {},
    }
    if doc is not None:
        for a in articles(doc.get("structure")):
            if not a.get("number"):
                continue
            text = article_text(a)
            rec["articles"][a["number"]] = {
                "title": a.get("title") or "",
                "status": a.get("status") or "active",
                "notes": a.get("notes") or [],
                "text": text,
                "hash": hashlib.sha1(text.encode()).hexdigest()[:16],
            }
    return rec


def valid_on(doc: dict, day: str) -> bool:
    v = doc.get("edition_valid") or {}
    return bool(v.get("from")) and v["from"] <= day and (not v.get("to") or day <= v["to"])


class Editions:
    """Consolidated editions by id: data/processed/acts, else (with fetch) arlis.am."""

    def __init__(self, fetch: bool):
        self.fetch, self.client, self.fetched = fetch, None, 0

    def get(self, cid: int) -> dict | None:
        p = PROCESSED / f"{cid}.json"
        if p.exists():
            return json.loads(p.read_text("utf-8"))
        if not self.fetch:
            return None
        if self.client is None:
            sys.path.insert(0, str(REPO / "scripts"))
            from scripts.common.http import PoliteClient
            self.client = PoliteClient()
        from scripts.arlis.fetch_updates import BASE, fetch_and_store
        self.fetched += 1
        return fetch_and_store(self.client, f"{BASE}/hy/acts/{cid}")


def edition_on(act: dict, day: str, eds: Editions) -> tuple[dict | None, dict | None]:
    """(edition entry, its text) of the edition in force on `day`, by the validity period of the
    consolidated texts. The date of an entry in act.editions is the date of the changing act, not
    the day the edition came into force: an edition can come into force months later, and one
    adopted later can apply earlier. (None, act) when the current text was already in force."""
    if valid_on(act, day) or not (act.get("edition_valid") or {}).get("from"):
        return None, act
    cands = sorted([e for e in act.get("editions") or [] if e.get("date") and e["date"] <= day
                    and e.get("consolidated_id") and e["consolidated_id"] != act["arlis_id"]],
                   key=lambda e: e["date"], reverse=True)
    for e in cands[:12]:
        doc = eds.get(e["consolidated_id"])
        if doc is not None and valid_on(doc, day):
            return e, doc
    return {"date": None, "consolidated_id": None}, None


def build(day: str | None, fetch: bool) -> dict:
    today = day or max(json.loads(p.read_text("utf-8"))["fetched_at"] for p in ACTS.glob("*.json"))[:10]
    eds = Editions(fetch)
    acts = [json.loads(p.read_text("utf-8")) for p in sorted(ACTS.glob("*.json"))]
    acts = [a for a in acts if a["lang"] == "hy"]
    out = {"date": today, "acts": {}, "decisions": {}, "fetched": 0, "without_texts": []}
    for act in acts:
        if day and (act.get("dates") or {}).get("adopted") and act["dates"]["adopted"] > day:
            continue  # the act did not exist yet
        e, doc = edition_on(act, today, eds) if day else (None, act)
        if doc is not None and act.get("structure") and not doc.get("structure"):
            doc = None  # an edition whose text did not split into articles cannot be compared
        rec = act_record(act, doc, today, e)
        if doc is None:
            out["without_texts"].append(rec["base_id"])
        out["acts"][str(rec["base_id"])] = rec
    out["fetched"] = eds.fetched
    for d in json.loads(PRACTICE.read_text("utf-8")):
        if d.get("date") and d["date"] <= today:
            out["decisions"][d["id"]] = {k: d.get(k) for k in (
                "court", "chamber", "case_number", "date", "topic_hy", "topic_ru", "topic_en", "positions", "addresses")}
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--date", help="the base as it was on this day (YYYY-MM-DD)")
    ap.add_argument("--fetch", action="store_true", help="download editions missing in data/processed")
    args = ap.parse_args()
    if args.date:
        date.fromisoformat(args.date)
    snap = build(args.date, args.fetch)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{snap['date']}.json"
    path.write_text(json.dumps(snap, ensure_ascii=False), "utf-8")
    print(f"{path.relative_to(REPO)}: {len(snap['acts'])} acts ({len(snap['without_texts'])} without texts, "
          f"{snap['fetched']} editions fetched), {len(snap['decisions'])} decisions", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
