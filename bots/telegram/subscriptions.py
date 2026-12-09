"""Subscriptions of the bot's readers and the rule that decides which changes reach them.

The rule is the site's (lib/monitoring/match.ts): a change concerns a reader through a followed
norm ("{base_id}:art{N}"), else a followed act (base_id), else a followed sphere; norms and acts
are matched for the changed act itself and for the acts a court decision cites. Both sides are
tested on the same cases (tests/monitoring/match_cases.json).

The store is one JSON file, data/bot/subscriptions.json (not committed: it holds chat ids):
{"<chat_id>": {"lang": "ru", "spheres": [], "acts": [], "norms": [], "paused": false, "sent": []}}
Nothing else about a reader is kept: no names, no usernames, no message texts.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
STORE = REPO / "data" / "bot" / "subscriptions.json"
SENT_KEPT = 3000  # ids of changes already sent to a chat, newest last


def norm_key(base_id: int, article: str) -> str:
    return f"{base_id}:art{article}"


def match_of(item: dict, f: dict) -> dict | None:
    touched: list[tuple[int, list[str]]] = []
    if item.get("base_id") is not None:
        touched.append((item["base_id"], [a["number"] for a in item.get("articles") or []]))
    for c in item.get("cited") or []:
        touched.append((c["base_id"], c.get("articles") or []))
    norms, acts, spheres = f.get("norms") or [], f.get("acts") or [], f.get("spheres") or []
    for base, arts in touched:
        for n in arts:
            if norm_key(base, n) in norms:
                return {"by": "norm", "value": norm_key(base, n)}
    for base, _ in touched:
        if base in acts:
            return {"by": "act", "value": str(base)}
    for s in item.get("spheres") or []:
        if s in spheres:
            return {"by": "sphere", "value": s}
    return None


def follows_any(f: dict) -> bool:
    return bool(f.get("spheres") or f.get("acts") or f.get("norms"))


class Store:
    def __init__(self, path: Path = STORE):
        self.path = path
        self.data: dict[str, dict] = json.loads(path.read_text("utf-8")) if path.exists() else {}

    def chat(self, chat_id: int | str) -> dict:
        return self.data.setdefault(str(chat_id), {"lang": "hy", "spheres": [], "acts": [], "norms": [],
                                                   "paused": False, "sent": []})

    def mark_sent(self, chat_id: int | str, ids: list[str]) -> None:
        c = self.chat(chat_id)
        c["sent"] = (c["sent"] + [i for i in ids if i not in c["sent"]])[-SENT_KEPT:]

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=1), "utf-8")
        os.replace(tmp, self.path)
