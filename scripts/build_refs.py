"""Reference data for document cards: titles of related acts and an act-number lookup.

    python scripts/build_refs.py

Reads data/processed/index.json (the whole ARLIS dump) and the working set in public/data/acts,
writes public/data/refs.json:

  acts    — every act a working-set act points to (relations, changing acts): number, type,
            titles by language, adoption date, status. Acts newer than the 2023 dump are not
            there; the card then shows what the edition list says ("13.11.2025, ՀՕ-392-Ն").
  numbers — number of every law, code and the Constitution (Armenian) -> [base act id, date] pairs,
            so that "ՀՕ-239-Ն" inside a text can link to the act even outside the working set.
  law_titles — normalised title of every law and code (hy, ru, en) -> base act id.
  bases   — every base act named in numbers or law_titles -> Armenian title, number, status and
            date of loss of force (newest record of the act in the dump), so that a reference
            to a law outside the working set can still say that the law lost force (step 13).
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROCESSED = ROOT / "data" / "processed"
PUBLIC = ROOT / "public" / "data"


# Must match lib/xref/titles.ts (titleKey).
TITLE_PREFIXES = (
    "հհ օրենքը ",
    "հայաստանի հանրապետության օրենքը ",
    "закон ра ",
    "закон республики армения ",
    "law of the republic of armenia ",
    "law of the ra ",
    "ra law ",
)


def title_key(title: str) -> str:
    s = unicodedata.normalize("NFC", title).lower().replace("և", "եվ").replace("եւ", "եվ").replace("ё", "е")
    s = re.sub(r"[^\w]+", " ", s).strip()
    for p in TITLE_PREFIXES:
        if s.startswith(p):
            s = s[len(p):]
            break
    return s


def main() -> None:
    index = json.loads((PROCESSED / "index.json").read_text("utf-8"))
    by_id = {x["id"]: x for x in index}

    wanted: set[int] = set()
    for f in (PUBLIC / "acts").glob("*.json"):
        act = json.loads(f.read_text("utf-8"))
        for ids in (act.get("relations") or {}).values():
            wanted.update(ids)
        for e in act.get("editions") or []:
            if e.get("changing_act_id"):
                wanted.add(e["changing_act_id"])

    acts = {}
    for i in sorted(wanted):
        x = by_id.get(i)
        if not x:
            continue
        acts[str(i)] = {
            "number": x.get("number") or None,
            "type": x.get("type"),
            "titles": x.get("titles") or {x["lang"]: x["title"]},
            "adopted": (x.get("dates") or {}).get("adopted"),
            "status": x.get("status"),
        }

    # Law numbers restart every year (ՀՕ-10-Ն exists in many years), so each number keeps
    # [id, adoption date] pairs and the text's date picks one.
    numbers: dict[str, list[list]] = {}
    # Consolidated editions count too (many originals are not in the dump); they point to the
    # base act, which is the id a link should open.
    seen: set[tuple[str, int]] = set()
    for x in index:
        if x["lang"] != "hy" or x.get("type") not in ("law", "code", "constitution"):
            continue
        number = (x.get("number") or "").strip()
        if not number:
            continue
        base = x.get("base_id") or x["id"]
        if (number, base) in seen:
            continue
        seen.add((number, base))
        numbers.setdefault(number, []).append([base, (x.get("dates") or {}).get("adopted")])

    # Law titles in every language -> base act, for «… մասին» օրենքի / Закона РА «О …» in texts.
    # Amending laws share long generic titles; a title is kept only when one standing law has it
    # (the one with consolidated editions wins over amending acts that reuse the words).
    consolidated = Counter(x.get("base_id") for x in index if x.get("doc_kind") == "consolidated")
    candidates: dict[str, set[int]] = {}
    for x in index:
        if x.get("type") not in ("law", "code"):
            continue
        base = x.get("base_id") or x["id"]
        for t in (x.get("titles") or {x["lang"]: x["title"]}).values():
            k = title_key(t)
            if len(k) >= 6:
                candidates.setdefault(k, set()).add(base)
    law_titles = {}
    for k, bases in candidates.items():
        ranked = sorted(bases, key=lambda b: -consolidated.get(b, 0))
        if len(ranked) == 1 or consolidated.get(ranked[0], 0) > consolidated.get(ranked[1], 0):
            law_titles[k] = ranked[0]

    # Status of every act a reference can resolve to, from its newest record in the dump.
    latest: dict[int, dict] = {}
    for x in index:
        if x.get("type") not in ("law", "code", "constitution"):
            continue
        base = x.get("base_id") or x["id"]
        cur = latest.get(base)
        if cur is None or (x["lang"] == "hy", x["id"]) > (cur["lang"] == "hy", cur["id"]):
            latest[base] = x
    named = {b for pairs in numbers.values() for b, _ in pairs} | set(law_titles.values())
    bases = {}
    for b in sorted(named):
        x = latest.get(b)
        if not x:
            continue
        bases[str(b)] = {
            "t": (x.get("titles") or {}).get("hy") or x["title"],
            "n": x.get("number") or None,
            "s": x.get("status"),
            "l": (x.get("dates") or {}).get("lost_force"),
        }

    out = {
        "_comment": "Built by scripts/build_refs.py from the ARLIS dump; see that script.",
        "acts": acts,
        "numbers": numbers,
        "law_titles": law_titles,
        "bases": bases,
    }
    (PUBLIC / "refs.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"refs.json: {len(acts)} of {len(wanted)} related acts found in the dump, {len(numbers)} act numbers, {len(law_titles)} law titles, {len(bases)} base acts")


if __name__ == "__main__":
    main()
