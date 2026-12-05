"""Drafts of a channel post on the week's most important changes (step 14.5).

Takes the newest monitoring run (public/data/monitoring/changes.json), picks 3-5 changes by
importance (one per act, decisions last) and writes data/channel_drafts/{date}.{hy,ru}.md. The
text of a change is its checked description (detect_changes.py: norm markers, numbers and
language checked), else the plain one; norms become links to the site. Nothing is published:
an editor reads the draft and posts it by hand.

    SITE_URL=https://... python3 -m scripts.monitoring.channel_post [--count 5]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from scripts.changes.cards import card_lines
from scripts.monitoring.summary_text import render

REPO = Path(__file__).resolve().parents[2]
CHANGES = REPO / "public" / "data" / "monitoring" / "changes.json"
TITLES = REPO / "public" / "data" / "titles.json"
OUT = REPO / "data" / "channel_drafts"
LANGS = ("hy", "ru")
TEXT = {
    "hy": {"head": "Օրենսդրության հիմնական փոփոխությունները՝ {a} – {b}", "more": "Բոլոր փոփոխությունները՝ {url}",
           "art": "հոդված", "kind": {"amended": "Փոփոխություն", "new_act": "Նոր ակտ", "lost_force": "Ուժը կորցրել է",
                                     "in_force_soon": "Ուժի մեջ է մտնում", "stops_soon": "Ուժը կորցնում է",
                                     "decision": "Դատական պրակտիկա"},
           "draft": "Սևագիր՝ ստուգել և հրապարակել ձեռքով։ Նկարագրությունները՝ «խմբագրության նյութ»։"},
    "ru": {"head": "Главные изменения законодательства: {a} – {b}", "more": "Все изменения: {url}",
           "art": "ст.", "kind": {"amended": "Изменение", "new_act": "Новый акт", "lost_force": "Утратил силу",
                                  "in_force_soon": "Вступает в силу", "stops_soon": "Утрачивает силу",
                                  "decision": "Судебная практика"},
           "draft": "Черновик: проверить и опубликовать вручную. Описания — «материал редакции»."},
}


def dmy(iso: str) -> str:
    return f"{iso[8:10]}.{iso[5:7]}.{iso[:4]}"


def pick(items: list[dict], count: int) -> list[dict]:
    out, acts = [], set()
    for it in sorted(items, key=lambda x: (x["kind"] == "decision", -x["importance"], x["date"])):
        key = it.get("base_id") or it["id"]
        if key in acts:
            continue
        acts.add(key)
        out.append(it)
        if len(out) == count:
            break
    return out


def entry(it: dict, lang: str, site: str, titles: dict) -> str:
    t = TEXT[lang]
    if it["kind"] == "decision":
        name, url = it.get("case_number") or it["decision_id"], f"{site}/{lang}/practice/{it['decision_id']}"
    else:
        tt = titles.get(str(it["act_id"])) or {}
        name, url = tt.get(lang) or it.get("title") or "", f"{site}/{lang}/acts/{it['act_id']}"
    lines = [f"**{t['kind'][it['kind']]} · {dmy(it['date'])}**", name]
    summary = (it.get("summary") or {}).get(lang)
    if summary:
        lines.append(render(summary, lang, lambda aid, art, shown: f"[{shown}]({site}/{lang}/acts/{aid}#art-{art})"))
    if it["kind"] == "amended":  # step 18: the explained articles, one line each
        lines += card_lines(it["act_id"], lang, link=lambda art, shown: f"[{shown}]({url}#art-{art})")
    if not summary and it.get("articles"):
        lines.append(", ".join(f"[{t['art']} {a['number']}]({url}#art-{a['number']})" for a in it["articles"][:8]))
    lines.append(url)
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--count", type=int, default=5, choices=range(3, 6))
    args = ap.parse_args()
    site = os.environ.get("SITE_URL", "http://localhost:3000").rstrip("/")
    run = json.loads(CHANGES.read_text("utf-8"))
    titles = json.loads(TITLES.read_text("utf-8")).get("titles", {}) if TITLES.exists() else {}
    chosen = pick(run["items"], args.count)
    if len(chosen) < 3:
        print(f"only {len(chosen)} changes: no post", file=sys.stderr)
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    for lang in LANGS:
        t = TEXT[lang]
        body = [f"<!-- {t['draft']} -->", f"## {t['head'].format(a=dmy(run['from']), b=dmy(run['to']))}",
                *(entry(it, lang, site, titles) for it in chosen),
                t["more"].format(url=f"{site}/{lang}/changes?view=monitor")]
        path = OUT / f"{run['to']}.{lang}.md"
        path.write_text("\n\n".join(body) + "\n", "utf-8")
        print(f"{path.relative_to(REPO)}: {len(chosen)} changes", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
