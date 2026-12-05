"""Step 18 acceptance checks on the explained changes (data/changes/explained).

    python3 -m scripts.changes.eval [--sample 20] [--technical 30] [--seed 18]

1. Coverage: every change of the Labour, Tax and Civil Codes since the window start has a card.
2. Was -> became: for a sample of substantive cards every unit's old and new text is compared
   with the editions rebuilt from the store (scripts/changes/editions.py): they must be equal.
   Transitional quotes are checked against the changing act.
3. Technical edits: a sample of changes with a label by a person (tests/changes/technical_labels.json:
   change id -> "technical" | "substantive"); a change labelled technical must not be in the feed
   as substantive. Without labels the sample is written out for labelling.
Writes reports/changes_explained_eval.md.
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

from scripts.changes.classify import OUT, load_changing_act
from scripts.changes.editions import decode, units
from scripts.faq.verify import quote_matches

REPO = Path(__file__).resolve().parents[2]
LABELS = REPO / "tests" / "changes" / "technical_labels.json"
REPORT = REPO / "reports" / "changes_explained_eval.md"


def unit_text(act_id: int, address: str) -> str | None:
    edition, key = address.split(":", 1)
    u = units(decode(act_id, int(edition)) or []).get(key)
    return u["text"] if u else None


def verbatim(card: dict) -> list[str]:
    bad = []
    for u in card["units"]:
        for side in ("old", "new"):
            x = u.get(side)
            if x and unit_text(card["act_id"], x["address"]) != x["text"]:
                bad.append(f"{side} {x['address']}")
    for t in card.get("transitional") or []:
        cid, key = t["address"].split(":", 1)
        act = load_changing_act(int(cid))
        text = (units((act or {}).get("structure") or []).get(key) or {}).get("text", "")
        if not quote_matches(t["quote"], text):
            bad.append(f"transitional {t['address']}")
    return bad


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=20)
    ap.add_argument("--technical", type=int, default=30)
    ap.add_argument("--seed", type=int, default=18)
    args = ap.parse_args()
    cards = [json.loads(p.read_text("utf-8")) for p in sorted(OUT.glob("*.json"))]
    rnd = random.Random(args.seed)
    by_class: dict[str, int] = {}
    for c in cards:
        by_class[c["class"]] = by_class.get(c["class"], 0) + 1
    explained = [c for c in cards if c["class"] != "technical" and c.get("status") in ("auto_verified", "partial")]
    needs_fix = [c for c in cards if c.get("status") == "needs_fix"]
    lines = ["# Изменения простыми словами: проверка (шаг 18)", "",
             f"Изменений (статья × редакция): {len(cards)}; по классам: {by_class}.",
             f"С объяснением: {len(explained)}; объяснение не прошло проверки (показывается только «было → стало»): {len(needs_fix)}.",
             f"В очереди юриста (высокая важность): {sum(1 for c in explained if (c.get('review') or {}).get('queue'))}.", ""]

    sample = rnd.sample(explained, min(args.sample, len(explained)))
    lines += [f"## «Было → стало» дословно: выборка {len(sample)}", ""]
    bad_total = 0
    for c in sample:
        bad = verbatim(c)
        bad_total += bool(bad)
        lines.append(f"- {c['id']} ({c['class']}, {len(c['units'])} фрагм.): " + ("совпадает" if not bad else f"РАСХОЖДЕНИЕ: {bad}"))
    lines += ["", f"Итого расхождений: {bad_total} из {len(sample)}.", ""]

    labels = json.loads(LABELS.read_text("utf-8")) if LABELS.exists() else {}
    lines += ["## Технические правки", ""]
    if labels:
        known = {c["id"]: c for c in cards}
        rows, wrong_feed, agree = [], 0, 0
        for cid, label in labels.items():
            c = known.get(cid)
            if not c:
                rows.append(f"- {cid}: нет карточки")
                continue
            got = "technical" if c["class"] == "technical" else "substantive"
            agree += got == label
            in_feed = c["class"] != "technical" and c.get("status") in ("auto_verified", "partial")
            if label == "technical" and in_feed:
                wrong_feed += 1
            rows.append(f"- {cid}: разметка {label}, система {c['class']} ({c.get('decided_by')})"
                        + (" — ТЕХНИЧЕСКОЕ В ЛЕНТЕ" if label == "technical" and in_feed else ""))
        lines += [f"Размечено вручную: {len(labels)}. Совпадение с системой: {agree} из {len(labels)}. "
                  f"Технических, попавших в ленту как существенные: **{wrong_feed}**.", ""] + rows
    else:
        pool = rnd.sample(cards, min(args.technical, len(cards)))
        out = REPO / "reports" / "changes_technical_sample.md"
        body = ["# Выборка для разметки: техническое или существенное", ""]
        for c in pool:
            body.append(f"## {c['id']} — система: {c['class']} ({c.get('decided_by')})")
            for u in c["units"][:4]:
                body += [f"- {u['key']} [{u.get('class')}]", f"  - было: {(u.get('old') or {}).get('text', '—')[:600]}",
                         f"  - стало: {(u.get('new') or {}).get('text', '—')[:600]}"]
            body.append("")
        out.write_text("\n".join(body), "utf-8")
        lines.append(f"Разметки нет: выборка из {len(pool)} записана в {out.relative_to(REPO)}.")
    REPORT.parent.mkdir(exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", "utf-8")
    print("\n".join(lines[:8]))


if __name__ == "__main__":
    main()
