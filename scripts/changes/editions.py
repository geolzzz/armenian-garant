"""Editions of an act from the edition store (public/data/editions/{act}.json) and their text units.

Python copy of lib/data/edition-decode.ts: the store keeps every structure node once and each
edition as a flat list of (depth, node id). A unit is the smallest addressable piece of text:
a part without points, a part's lead-in before its points, or a point with its subpoints.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
STORE = REPO / "public" / "data" / "editions"
ACTS = REPO / "public" / "data" / "acts"


@lru_cache(maxsize=8)
def load_store(act_id: int) -> dict | None:
    path = STORE / f"{act_id}.json"
    return json.loads(path.read_text("utf-8")) if path.exists() else None


def edition_rows(act_id: int) -> list[dict]:
    """Editions with texts, oldest first by the day each took effect."""
    store = load_store(act_id) or {"editions": []}
    rows = [e for e in store["editions"] if e.get("tree")]
    key = lambda e: ((e.get("valid") or {}).get("from") or e.get("date") or "", e["id"])  # noqa: E731
    return sorted(rows, key=key)


def valid_from(row: dict) -> str:
    return (row.get("valid") or {}).get("from") or row.get("date") or ""


def decode(act_id: int, edition_id: int) -> list[dict] | None:
    """The structure (list of nodes with children) of one edition."""
    store = load_store(act_id)
    row = next((e for e in (store or {}).get("editions", []) if e["id"] == edition_id), None)
    if not row or not row.get("tree"):
        return None
    nodes = store["nodes"]

    def strip(i):
        n = dict(nodes[i])
        n.pop("kind", None)
        if isinstance(n.get("points"), list):
            n["points"] = [strip(x) if isinstance(x, int) else x for x in n["points"]]
        return n

    structure, stack = [], []
    tree = row["tree"]
    for i in range(0, len(tree), 2):
        depth, raw = tree[i], dict(nodes[tree[i + 1]])
        if isinstance(raw.get("parts"), int):
            raw["parts"] = [strip(p) if isinstance(p, int) else p for p in nodes[raw["parts"]]["parts"]]
        raw["children"] = []
        while stack and stack[-1][0] >= depth:
            stack.pop()
        (stack[-1][1]["children"] if stack else structure).append(raw)
        stack.append((depth, raw))
    return structure


def articles(nodes):
    for n in nodes:
        if n.get("kind") == "article":
            yield n
        yield from articles(n.get("children") or [])


def _point_text(pt: dict) -> str:
    subs = " ".join(f"{s.get('number', '')}) {s.get('text', '')}" for s in pt.get("subpoints") or [])
    return (pt.get("text") or "") + (" " + subs if subs else "")


def units(structure: list[dict]) -> dict[str, dict]:
    """'art15:p2:pt3' -> {text, article, title}; an article with no parts gets 'art15'."""
    out: dict[str, dict] = {}
    for a in articles(structure):
        art = f"art{a['number']}"
        meta = {"article": a["number"], "title": a.get("title") or "", "status": a.get("status")}
        parts = a.get("parts") or []
        if not parts:
            text = " ".join(a.get("intro") or [])
            out[art] = {**meta, "text": text}
            continue
        for p in parts:
            key = f"{art}:p{p.get('number', '1')}"
            points = p.get("points") or []
            if p.get("text") or not points:
                out[key] = {**meta, "text": p.get("text") or ""}
            for pt in points:
                out[f"{key}:pt{pt.get('number', '')}"] = {**meta, "text": _point_text(pt)}
    return out
