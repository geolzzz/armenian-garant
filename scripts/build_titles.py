"""Titles of the acts of the working set in three languages (fix-review-01, B1).

public/data/titles.json: {hy_original_id: {"hy": ..., "ru": ..., "en": ..., "ai": ["en"]}}
  - an official translation of the working set (index.json rows with original_id) gives its title;
  - otherwise the AI translation (public/data/translations/{id}.{lang}.json), marked in "ai";
  - otherwise no title in that language: the interface shows the Armenian one, marked "no translation".
Titles are stored as in the source (often upper case); the interface puts them in normal case.
Every id of a translation also points at its original's entry ("alias").

Run after new translations: python3 scripts/build_titles.py
"""
from __future__ import annotations

import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DATA = REPO / "public" / "data"


def main() -> int:
    rows = json.loads((DATA / "index.json").read_text("utf-8"))
    out: dict[str, dict] = {}
    alias: dict[str, int] = {}
    for r in rows:
        orig = r["arlis_id"] if r["lang"] == "hy" else r.get("original_id") or r["arlis_id"]
        e = out.setdefault(str(orig), {})
        e.setdefault(r["lang"], r["title"])
        if r["arlis_id"] != orig:
            alias[str(r["arlis_id"])] = orig
    ai = 0
    for p in sorted((DATA / "translations").glob("*.*.json")):
        sid, lang = p.name.split(".")[:2]
        if lang not in ("ru", "en"):
            continue
        e = out.setdefault(sid, {})
        if lang in e:
            continue  # the official translation wins
        try:
            title = json.loads(p.read_text("utf-8")).get("title")
        except json.JSONDecodeError:
            continue
        if title:
            e[lang] = title
            e.setdefault("ai", []).append(lang)
            ai += 1
    (DATA / "titles.json").write_text(
        json.dumps({"titles": out, "alias": alias}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    n = {l: sum(1 for e in out.values() if l in e) for l in ("hy", "ru", "en")}
    print(f"acts {len(out)}: hy {n['hy']}, ru {n['ru']}, en {n['en']} (AI titles {ai})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
