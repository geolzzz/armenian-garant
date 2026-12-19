"""Explained changes (step 18) for the Telegram bot and the channel drafts.

Reads the public set written by scripts/changes/classify.py (public/data/explained/index.json):
for an edition, the explained articles, most important first, as one line each.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
INDEX = REPO / "public" / "data" / "explained" / "index.json"
RANK = {"high": 3, "medium": 2, "low": 1}
ART = {"hy": "հոդված", "ru": "ст.", "en": "Art."}


@lru_cache(maxsize=1)
def _rows() -> list[dict]:
    return json.loads(INDEX.read_text("utf-8")) if INDEX.exists() else []


def explained_for(edition_id: int) -> list[dict]:
    rows = [r for r in _rows() if r["edition_id"] == edition_id and r.get("explained") and r.get("summary")]
    return sorted(rows, key=lambda r: (-max((RANK[w["importance"]] for w in r.get("who") or []), default=0),
                                       r["article"]))


def card_lines(edition_id: int, lang: str, limit: int = 3, link=None) -> list[str]:
    """'ст. 207.1: <first sentence>' for the most important explained articles of an edition;
    link(article, shown) makes the article label a link."""
    out = []
    for r in explained_for(edition_id)[:limit]:
        shown = f"{ART[lang]} {r['article']}"
        label = link(r["article"], shown) if link else shown
        out.append(f"{label}: {r['summary'][lang]}")
    return out
