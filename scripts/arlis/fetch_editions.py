"""Editions of acts for the history and comparison screens (step 08).

ARLIS keeps every consolidated edition («Ինկորպորացիա») as a document of its own; act.editions
lists them with the changing act. Most texts up to April 2023 are in the open-data dump
(data/processed/acts); later ones are fetched from arlis.am with the polite client of step 01
(robots.txt, 1 request per second, cache in data/raw/http_cache) when --fetch is given.

The texts are stored compactly for the prototype: every distinct article (and heading) is kept
once, and an edition is the list of the nodes it consists of. A code with 150 editions takes a
few megabytes instead of hundreds.

    python3 scripts/arlis/fetch_editions.py [--act 233594 ...] [--codes] [--fetch]

Output: public/data/editions/{current_arlis_id}.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

PROCESSED = ROOT / "data" / "processed" / "acts"
PUBLIC = ROOT / "public" / "data"
OUT = PUBLIC / "editions"
# Civil Code, Labour Code, Tax Code, Civil Procedure Code, Law on Normative Legal Acts.
DEFAULT = [233594, 227661, 230455, 230005, 218697]


def load(arlis_id: int) -> dict | None:
    p = PROCESSED / f"{arlis_id}.json"
    if not p.exists():
        p = PUBLIC / "acts" / f"{arlis_id}.json"
    return json.loads(p.read_text("utf-8")) if p.exists() else None


class Store:
    def __init__(self) -> None:
        self.nodes: list[dict] = []
        self.index: dict[str, int] = {}

    def add(self, node: dict) -> int:
        key = json.dumps(node, ensure_ascii=False, sort_keys=True)
        if key not in self.index:
            self.index[key] = len(self.nodes)
            self.nodes.append(node)
        return self.index[key]

    def part(self, pt: dict) -> dict:
        """A part node; its points (lists of up to a hundred items) are nodes of their own too."""
        out = {"kind": "part", **pt}
        if pt.get("points"):
            out["points"] = [self.add({"kind": "point", **x}) for x in pt["points"]]
        return out

    def tree(self, nodes: list[dict], depth: int = 0) -> list[int]:
        flat: list[int] = []
        for n in nodes:
            payload = {k: v for k, v in n.items() if k != "children" and not k.startswith("_") and v not in (None, [], "")}
            # The text and the notes change separately (a note grows when any part is amended).
            if payload.get("parts"):
                # Each part is its own node: an amendment of one part of a long article (the Tax
                # Code has articles with tables of hundreds of rows) adds only that part.
                ids = [self.add(self.part(pt)) for pt in payload["parts"]]
                payload["parts"] = self.add({"kind": "text", "parts": ids})
            flat += [depth, self.add(payload)]
            flat += self.tree(n.get("children") or [], depth + 1)
        return flat


def build(act: dict, fetch_client=None) -> dict:
    store = Store()
    editions = []
    seen = set()
    entries = [{"consolidated_id": act["arlis_id"], "date": (act.get("edition_valid") or {}).get("from"),
                "changing_act": None, "changing_act_id": None, "current": True}]
    entries += [e for e in act.get("editions") or [] if e.get("consolidated_id") and e["consolidated_id"] != act["arlis_id"]]
    missing = 0
    for e in entries:
        cid = e["consolidated_id"]
        if cid in seen:
            continue
        seen.add(cid)
        doc = load(cid)
        if doc is None and fetch_client is not None:
            from arlis.fetch_updates import BASE, fetch_and_store
            doc = fetch_and_store(fetch_client, f"{BASE}/hy/acts/{cid}")
        row = {
            "id": cid,
            "date": e.get("date"),
            "changing_act": e.get("changing_act"),
            "changing_act_id": e.get("changing_act_id"),
            "current": bool(e.get("current")),
        }
        # A code whose text did not split into articles (a parse failure of the dump, all the text
        # in the preamble) is not stored: it would weigh megabytes and could not be compared.
        unparsed = doc is not None and act.get("structure") and not doc.get("structure")
        if doc is None or unparsed:
            missing += 1
            row["available"] = False
            if unparsed:
                row["unparsed"] = True
            editions.append(row)
            continue
        row.update({
            "available": True,
            "valid": doc.get("edition_valid"),
            "source_url": doc.get("source_url"),
            "fetched_at": doc.get("fetched_at"),
            "data_source": doc.get("data_source"),
            "preamble": store.add({"kind": "preamble", "text": doc.get("preamble") or []}),
            "parts": store.add({"kind": "parts", "parts": doc.get("parts") or []}),
            "tree": store.tree(doc.get("structure") or []),
        })
        editions.append(row)
    # Newest first by the date of the changing act; the current edition on top.
    editions.sort(key=lambda r: (not r["current"], "" if r["current"] else "~"), reverse=False)
    rest = sorted([r for r in editions if not r["current"]], key=lambda r: r["date"] or "", reverse=True)
    editions = [r for r in editions if r["current"]] + rest
    print(f"{act['arlis_id']} {act['title'][:50]}: {len(editions)} editions, {missing} missing, {len(store.nodes)} nodes", file=sys.stderr)
    return {"act_id": act["arlis_id"], "base_id": act.get("base_id"), "editions": editions, "nodes": store.nodes}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--act", type=int, action="append", default=[])
    ap.add_argument("--codes", action="store_true", help="all codes of the working set as well")
    ap.add_argument("--fetch", action="store_true", help="fetch editions missing locally from arlis.am")
    args = ap.parse_args()
    ids = args.act or list(DEFAULT)
    if args.codes:
        index = json.loads((PUBLIC / "index.json").read_text("utf-8"))
        ids += [a["arlis_id"] for a in index if a["lang"] == "hy" and a["type"] in ("code", "constitution")]
    client = None
    if args.fetch:
        from common.http import PoliteClient
        client = PoliteClient()
    OUT.mkdir(parents=True, exist_ok=True)
    for i in dict.fromkeys(ids):
        act = load(i)
        if not act:
            print(f"{i}: not in the working set", file=sys.stderr)
            continue
        data = build(act, client)
        p = OUT / f"{i}.json"
        p.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"  -> {p.relative_to(ROOT)} {p.stat().st_size // 1024} KB", file=sys.stderr)
    write_index()
    return 0


def write_index() -> None:
    """editions/index.json: edition id -> the current act whose store holds it."""
    index = {}
    for p in sorted(OUT.glob("*.json")):
        if p.name == "index.json":
            continue
        data = json.loads(p.read_text("utf-8"))
        for e in data["editions"]:
            if e.get("available") and not e.get("current"):
                index[str(e["id"])] = data["act_id"]
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")), "utf-8")


if __name__ == "__main__":
    sys.exit(main())
