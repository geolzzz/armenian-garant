"""Feed of legislative changes for the home page and /changes (step 02).

Three kinds, read from the working set (public/data/acts):
- "amended": editions of the last 120 days before the data date (act.editions);
- "in_force": provisions that come into force after the data date, from article notes
  ("... ուժի մեջ է մտնում 2027 թվականի հունվարի 1-ից") and acts whose dates.in_force is later;
- "lost_force": provisions that stop working after the data date ("գործում է մինչև ...") and
  acts that lost force in the last 120 days.

Only the Armenian original is read. The same rules are used by lib/act-notes.ts for the plaques.

    python3 scripts/build_changes.py   ->  public/data/changes.json
"""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ACTS = ROOT / "public" / "data" / "acts"
OUT = ROOT / "public" / "data" / "changes.json"
WINDOW = 120

MONTHS = {m: f"{i:02d}" for i, m in enumerate(
    "հունվարի փետրվարի մարտի ապրիլի մայիսի հունիսի հուլիսի օգոստոսի սեպտեմբերի հոկտեմբերի նոյեմբերի դեկտեմբերի".split(), 1)}
LONG_DATE = re.compile(r"(\d{4})\s+թվականի\s+(" + "|".join(MONTHS) + r")\s+(\d{1,2})")
PAIR = re.compile(r"\d{2}\.\d{2}\.(?:\d{2}|\d{4})\s+((?:ՀՕ|ՍԴՈ|ՀՀԿ)-\d+(?:-Ն)?)")
LATER = re.compile(r"ուժի\s+մեջ\s+(?:է|են)\s+մտնում")
UNTIL = re.compile(r"գործում\s+է\s+մինչև")


def articles(nodes):
    for n in nodes:
        if n["kind"] == "article":
            yield n
        else:
            yield from articles(n.get("children") or [])


def main() -> None:
    acts = [json.loads(p.read_text("utf-8")) for p in sorted(ACTS.glob("*.json"))]
    acts = [a for a in acts if a["lang"] == "hy"]
    data_date = max(a["fetched_at"] for a in acts)[:10]
    since = (date.fromisoformat(data_date) - timedelta(days=WINDOW)).isoformat()
    items = []

    def add(kind, day, a, **extra):
        items.append({"kind": kind, "date": day, "act_id": a["arlis_id"], "base_id": a.get("base_id"),
                      "title": a["title"], "number": a.get("number"), **extra})

    for a in acts:
        for e in a.get("editions") or []:
            if e.get("date") and since <= e["date"] <= data_date:
                add("amended", e["date"], a, changing_act=e.get("changing_act"),
                    changing_act_id=e.get("changing_act_id"))
        d = a.get("dates") or {}
        if d.get("in_force") and d["in_force"] > data_date:
            add("in_force", d["in_force"], a)
        if d.get("lost_force") and since <= d["lost_force"] <= data_date:
            add("lost_force", d["lost_force"], a)
        seen = set()
        for art in articles(a.get("structure") or []):
            for raw in art.get("notes") or []:
                note = raw.replace("․", ".")
                later, until = LATER.search(note), UNTIL.search(note)
                m = LONG_DATE.search(note)
                if not (later or until) or not m:
                    continue
                day = f"{m[1]}-{MONTHS[m[2]]}-{int(m[3]):02d}"
                if day <= data_date:
                    continue
                kind = "lost_force" if until else "in_force"
                key = (kind, day, art["number"])
                if key in seen:
                    continue
                seen.add(key)
                act = PAIR.search(note)
                add(kind, day, a, article=art["number"], changing_act=act[1] if act else None)

    order = {"in_force": 0, "lost_force": 1, "amended": 2}
    # Coming changes: nearest first; past ones: newest first.
    items.sort(key=lambda x: (order[x["kind"]], x["date"] if x["kind"] != "amended" else "", x["date"]), reverse=False)
    items = ([x for x in items if x["kind"] != "amended"]
             + sorted([x for x in items if x["kind"] == "amended"], key=lambda x: x["date"], reverse=True))
    OUT.write_text(json.dumps({"data_date": data_date, "window_days": WINDOW, "items": items},
                              ensure_ascii=False, indent=1) + "\n", "utf-8")
    from collections import Counter
    print(data_date, Counter(x["kind"] for x in items))


if __name__ == "__main__":
    main()
