"""Titles of the acts of the working set in three languages (fix-review-01, B1).

public/data/titles.json: {hy_original_id: {"hy": ..., "ru": ..., "en": ..., "ai": ["en"]}}
  - an official translation of the working set (index.json rows with original_id) gives its title;
  - otherwise the AI translation (public/data/translations/{id}.{lang}.json), marked in "ai";
  - otherwise no title in that language: the interface shows the Armenian one, marked "no translation".
Titles are stored as in the source (often upper case); the interface puts them in normal case.
Every id of a translation also points at its original's entry ("alias").

Editor corrections of display titles: scripts/title_fixes.json.

Run after new translations: python3 scripts/build_titles.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DATA = REPO / "public" / "data"
FIXES = REPO / "scripts" / "title_fixes.json"
# Some official Russian translations carry a stray "ЗАКОН РА" before a code's name, or "РА" twice:
# "ЗАКОН РА НАЛОГОВЫЙ КОДЕКС", "ЗАКОН РА АДМИНИСТРАТИВНО-ПРОЦЕССУАЛЬНЫЙ КОДЕКС РА".
STRAY_LAW = re.compile(r"^ЗАКОН РА (?=.*КОДЕКС)")


def tidy(title: str, lang: str) -> str:
    if lang != "ru" or not STRAY_LAW.match(title):
        return title
    t = STRAY_LAW.sub("", title)
    t = re.sub(r"\s+РА$", "", t)
    return f"{t} РА"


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
    for e in out.values():
        for lang in ("ru",):
            if lang in e:
                e[lang] = tidy(e[lang], lang)
    fixes = json.loads(FIXES.read_text("utf-8")) if FIXES.exists() else {}
    for sid, fix in fixes.items():
        if sid.startswith("_") or sid not in out:
            continue
        for lang in ("hy", "ru", "en"):
            if fix.get(lang):
                out[sid][lang] = fix[lang]
                out[sid].setdefault("edited", []).append(lang)
    (DATA / "titles.json").write_text(
        json.dumps({"titles": out, "alias": alias}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    n = {l: sum(1 for e in out.values() if l in e) for l in ("hy", "ru", "en")}
    print(f"acts {len(out)}: hy {n['hy']}, ru {n['ru']}, en {n['en']} (AI titles {ai})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
