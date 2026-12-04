"""Find references to norms in court decisions and turn them into our norm addresses.

    python3 -m scripts.practice.link_norms            # all decisions in data/processed/practice
    python3 -m scripts.practice.link_norms --sample 30 --show   # print references for checking

Armenian decisions cite norms with the act first, in the genitive:
    «ՀՀ քաղաքացիական օրենսգրքի 15-րդ հոդվածի 2-րդ մասի 3-րդ կետ»
    «Օրենսգրքի 134-րդ և 135-րդ հոդվածները» (after «(այսուհետ՝ Օրենսգիրք)»)
    ««Սնանկության մասին» ՀՀ օրենքի 15-րդ հոդված», «Սահմանադրության 61-րդ հոդված»
Several codes were replaced (criminal and criminal procedure 2022, civil procedure and judicial
2018, administrative procedure 2014, electoral 2016), so the code is chosen by the decision date
unless the text says it means the repealed one. For the five acts with a stored edition history
(public/data/editions) the reference also names the edition in force on the decision date.

Writes back "norms" into every decision file and the reverse index
data/processed/practice/by_norm/{act_id}.json: article -> decisions (act_id is the current
Armenian act of the working set).
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
from collections import defaultdict
from pathlib import Path

from scripts.build_refs import title_key

REPO = Path(__file__).resolve().parents[2]
PRACTICE = REPO / "data" / "processed" / "practice"
PUBLIC = REPO / "public" / "data"

# Code name (lowercase, «և» as «եվ») -> [(valid from, base id)], newest last.
CODES: dict[str, list[tuple[str, int]]] = {
    "քաղաքացիական օրենսգ": [("0000", 29)],
    "քաղաքացիական դատավարության օրենսգ": [("0000", 31), ("2018-04-09", 120057)],
    "քրեական օրենսգ": [("0000", 22625), ("2022-07-01", 153080)],
    "քրեական դատավարության օրենսգ": [("0000", 33), ("2022-07-01", 154763)],
    "վարչական դատավարության օրենսգ": [("0000", 40775), ("2014-01-07", 87705)],
    "վարչական իրավախախտումների վերաբերյալ օրենսգ": [("0000", 20)],
    "աշխատանքային օրենսգ": [("0000", 51)],
    "հարկային օրենսգ": [("2018-01-01", 109017)],
    "ընտանեկան օրենսգ": [("0000", 49)],
    "հողային օրենսգ": [("0000", 39)],
    "ջրային օրենսգ": [("0000", 41)],
    "անտառային օրենսգ": [("0000", 21354)],
    "դատական օրենսգ": [("0000", 33763), ("2018-04-09", 119531)],
    "ընտրական օրենսգ": [("0000", 68713), ("2016-06-01", 105967)],
    "քրեակատարողական օրենսգ": [("0000", 164938)],
    "ընդերքի մասին օրենսգ": [("0000", 72865)],
    "մաքսային օրենսգ": [("0000", 159647)],
}
CONSTITUTION = 102510
OLD_CONSTITUTION = 75780  # 1995 Constitution as amended in 2005; renumbered by the 2015 reform


# The original 1995 text (before the amendments of 27.11.2005) is not in the ARLIS dump: references
# of earlier decisions to it stay unlinked rather than pointing to an edition they did not cite.
CONSTITUTION_2005_FROM = "2005-12-06"


def constitution(date: str | None, near: str = "") -> int | None:
    d = date or "9999"
    if d < CONSTITUTION_2005_FROM:
        return OLD_CONSTITUTION if re.search(r"2005\s+թվականի", near) else None
    if re.search(r"2005\s+թվականի|1995\s+թվականի|նախկին\s+խմբագրությամբ", near):
        return OLD_CONSTITUTION
    return OLD_CONSTITUTION if d < "2015-12-22" else CONSTITUTION

FOREIGN = re.compile(
    r"(?<!\w)(?:ռդ|ռֆ|ռուսաստանի|դաշնության|վրաստանի|ֆրանսիայի|գերմանիայի|բելառուսի|ղազախստանի|ուկրաինայի|լատվիայի|լիտվայի|էստոնիայի|մոլդովայի|ադրբեջանի)(?!\w)"
)
OLD_HINT = re.compile(r"ուժը\s+կորցրած|նախկինում\s+գործող|գործող\s+խմբագրությամբ\s+մինչև|1998\s+թվականի|2003\s+թվականի\s+ապրիլի\s+18")

ORD = r"(?:\s?-\s?(?:րդ|ին)|-?(?:րդ|ին|ի))?"
NUM = r"\d{1,4}(?:\.\d{1,3})*"
LIST = rf"{NUM}{ORD}(?:\s*(?:,|և|եվ|ու|կամ|-|–)\s*{NUM}{ORD})*"
ART = rf"(?P<arn>{LIST})\s*հոդված\w*"
PART = rf"(?:\s+(?P<pan>{LIST})\s*(?P<pa>մաս\w*|(?:ենթա)?կետ\w*|պարբերություն\w*))?"
POINT = rf"(?:\s+(?P<ptn>{LIST})\s*(?P<pt>(?:ենթա)?կետ\w*))?"
REF = re.compile(rf"(?<![\w.]){ART}{PART}{POINT}")
ALIAS = re.compile(r"\(\s*այսուհետ(?:\s+նաև)?\s*[՝`'’:]\s*([^)]{2,40}?)\s*\)")
LAW = re.compile(r"«([^«»]{3,200}?)»\s*(?:Հայաստանի\s+Հանրապետության\s+|ՀՀ\s+)?(?:սահմանադրական\s+)?օրենք\w*")


def low(s: str) -> str:
    return s.lower().replace("և", "եվ").replace("եւ", "եվ")


def fix_sup(n: str) -> str:
    """«426¹» loses its superscript in PDF text and reads «4261»: no code has that many articles."""
    if n.isdigit() and int(n) > 1300:
        return f"{n[:-1]}.{n[-1]}"
    return n


def numbers(s: str | None) -> list[str]:
    if not s:
        return []
    out = []
    for m in re.finditer(rf"({NUM}){ORD}(?:\s*[-–]\s*({NUM}){ORD})?", s):
        a, b = m.group(1), m.group(2)
        if b and a.isdigit() and b.isdigit() and 0 < int(b) - int(a) <= 20:
            out += [str(i) for i in range(int(a), int(b) + 1)]
        else:
            out += [a] + ([b] if b else [])
    return out


class Resolver:
    def __init__(self) -> None:
        refs = json.loads((PUBLIC / "refs.json").read_text("utf-8"))
        self.law_titles: dict[str, int] = refs["law_titles"]
        self.current: dict[int, dict] = {}  # base -> working-set act (hy)
        for x in json.loads((PUBLIC / "index.json").read_text("utf-8")):
            if x["lang"] == "hy":
                self.current[x["base_id"]] = x
        self._acts: dict[int, dict | None] = {}
        self._editions: dict[int, dict | None] = {}
        ed_index = PUBLIC / "editions" / "index.json"
        self.edition_store = set(json.loads(ed_index.read_text("utf-8")).values()) if ed_index.exists() else set()

    def code(self, phrase: str, date: str | None, near: str) -> int | None:
        p = low(phrase)
        # Codes of other states («ՌԴ քրեական օրենսգրքի», «Վրաստանի …») are not ours.
        if FOREIGN.search(p[-80:]):
            return None
        best = None
        for name, versions in CODES.items():
            if p.endswith(name) or name in p[-60:]:
                if best is None or len(name) > len(best[0]):
                    best = (name, versions)
        if not best:
            return None
        versions = best[1]
        if OLD_HINT.search(near) and len(versions) > 1:
            return versions[-2][1]
        d = date or "9999"
        valid = [b for since, b in versions if since <= d]
        return valid[-1] if valid else None

    def law(self, title: str, date: str | None = None) -> int | None:
        # «Հայաստանի Հանրապետության դատական օրենսգիրք» սահմանադրական օրենք: a code by its name.
        if "օրենսգիրք" in low(title):
            return self.code(re.sub(r"\s*օրենսգիրք.*$", " օրենսգ", low(title)), date, "")
        return self.law_titles.get(title_key(title))

    def act(self, base: int) -> dict | None:
        cur = self.current.get(base)
        if not cur:
            return None
        if base not in self._acts:
            p = PUBLIC / "acts" / f"{cur['arlis_id']}.json"
            self._acts[base] = json.loads(p.read_text("utf-8")) if p.exists() else None
        return self._acts[base]

    def edition_at(self, act: dict, date: str | None) -> int | None:
        """The stored edition in force on the date (for acts with an edition history)."""
        aid = act["arlis_id"]
        if aid not in self.edition_store or not date:
            return None
        if aid not in self._editions:
            p = PUBLIC / "editions" / f"{aid}.json"
            self._editions[aid] = json.loads(p.read_text("utf-8")) if p.exists() else None
        store = self._editions[aid]
        if not store:
            return None
        best = None
        for e in store["editions"]:
            v = e.get("valid") or {}
            if e.get("tree") and v.get("from") and v["from"] <= date and (not v.get("to") or date <= v["to"]):
                best = e["id"]
        return best


def articles(act: dict) -> dict[str, dict]:
    out: dict[str, dict] = {}

    def walk(nodes):
        for n in nodes:
            if n.get("kind") == "article" and n.get("number"):
                out[str(n["number"])] = n
            walk(n.get("children") or [])

    walk(act.get("structure") or [])
    return out


def address(act: dict, art: str, part: str | None, point: str | None, word: str | None) -> tuple[str, str | None, str | None] | None:
    """Our address for an article/part/point, checked against the act; None if absent."""
    arts = articles(act)
    node = arts.get(art)
    if not node:
        return None
    parts = node.get("parts") or []
    numbered = [p for p in parts if p.get("numbered", True)]
    # «կետ» without «մաս»: a part in older codes, a point in newer ones.
    if part and word and word.startswith("կետ") and not point:
        has_points = any(p.get("points") for p in parts)
        if has_points and len(parts) == 1:
            point, part = part, "1"
    a = f"{act['arlis_id']}:art{art}"
    if part:
        p = next((x for x in parts if str(x.get("number")) == part), None)
        if not p:
            return (a, None, None)
        a += f":p{part}"
        if point:
            if any(str(x.get("number")) == point for x in p.get("points") or []):
                return (a + f":pt{point}", part, point)
            return (a, part, None)
        return (a, part, None)
    del numbered
    return (a, None, None)


def find_refs(paragraphs: list[str], date: str | None, r: Resolver) -> list[dict]:
    aliases: dict[str, int] = {}
    out: list[dict] = []
    for pi, para in enumerate(paragraphs):
        # Aliases defined in this paragraph: «ՀՀ քրեական օրենսգրքի (այսուհետ՝ Օրենսգիրք)».
        for m in ALIAS.finditer(para):
            before = para[max(0, m.start() - 120) : m.start()]
            alias = low(m.group(1)).strip(" .,«»")
            base = None
            lm = list(LAW.finditer(before))
            if lm and lm[-1].end() >= len(before) - 3:
                base = r.law(lm[-1].group(1), date)
            if base is None and re.search(r"օրենսգ\w*\s*$", low(before)):
                base = r.code(re.sub(r"\w*\s*$", "", before).strip() + " " + re.search(r"(\w*)\s*$", before).group(1), date, before)
                if base is None:
                    base = r.code(before, date, before)
            if base is None and re.search(r"սահմանադրությ\w*\s*$", low(before)):
                base = constitution(date, before)
            if base and alias:
                aliases[alias] = base
        last_base: int | None = None
        last_end = 0
        for m in REF.finditer(para):
            before = para[max(0, m.start() - 160) : m.start()]
            lb = low(before)
            base = None
            gap_ok = False
            # The act right before the number: code, «law», Constitution, or an alias.
            mm = re.search(r"((?:\w+\s+){0,5}օրենսգ\w*)\s*(?:\([^)]*\)\s*)?$", lb)
            if mm:
                base = r.code(mm.group(1), date, lb)
                gap_ok = True
            if base is None:
                lm = list(LAW.finditer(before))
                if lm and re.fullmatch(r"\s*(?:\([^)]*\)\s*)?", before[lm[-1].end():]):
                    base = r.law(lm[-1].group(1), date)
                    gap_ok = True
            if base is None and re.search(r"սահմանադրությ\w*\s*(?:\([^)]*\)\s*)?$", lb):
                base = constitution(date, lb)
                gap_ok = base is not None
            if base is None:
                for alias, b in aliases.items():
                    if re.search(rf"(?<!\w){re.escape(alias)}\w*\s*$", lb):
                        base, gap_ok = b, True
                        break
            if base is None and re.search(r"(?:նույն|նշված|վերոնշյալ|միևնույն|միեվնույն)\s+(?:օրենսգ|օրենք)\w*\s*$", lb):
                base, gap_ok = last_base, last_base is not None
            if base is None and last_base is not None and re.fullmatch(r"[\s,]*(?:և|եվ|ու|կամ)?[\s,]*", para[last_end : m.start()]):
                base, gap_ok = last_base, True  # «…օրենսգրքի 15-րդ հոդվածի 2-րդ մասը և 17-րդ հոդվածը»
            if not gap_ok:
                continue
            last_base, last_end = base, m.end()
            if base is None:
                out.append({"base": None, "raw": m.group(0), "context": before[-60:]})
                continue
            arts = [fix_sup(a) for a in numbers(m.group("arn"))]
            parts = numbers(m.group("pan")) if m.group("pan") else [None]
            points = numbers(m.group("ptn")) if m.group("ptn") else [None]
            for a in arts:
                for p in parts if len(arts) == 1 else [None]:
                    for pt in points if len(arts) == 1 and len(parts) == 1 else [None]:
                        out.append(
                            {
                                "base": base,
                                "article": a,
                                "part": p,
                                "point": pt,
                                "word": m.group("pa"),
                                "raw": m.group(0),
                                "context": before[-60:],
                                "span": [pi, m.start(), m.end()],
                            }
                        )
    return out


def link(doc: dict, r: Resolver) -> list[dict]:
    refs = find_refs(doc.get("paragraphs") or [], doc.get("date"), r)
    agg: dict[tuple, dict] = {}
    links: dict[tuple, str] = {}
    for x in refs:
        if x["base"] is None:
            continue
        act = r.act(x["base"])
        addr = address(act, x["article"], x["part"], x["point"], x["word"]) if act else None
        # One link per phrase (a list «2-րդ և 3-րդ մասերով» links to the first norm).
        if addr and tuple(x["span"]) not in links:
            links[tuple(x["span"])] = addr[0]
        key = (x["base"], x["article"], addr[1] if addr else x["part"], addr[2] if addr else x["point"])
        if key not in agg:
            agg[key] = {
                "base": x["base"],
                "act_id": act["arlis_id"] if act else None,
                "article": x["article"],
                "part": key[2],
                "point": key[3],
                "address": addr[0] if addr else None,
                "edition_id": r.edition_at(act, doc.get("date")) if act and addr else None,
                "count": 0,
                "tagged": False,
            }
        agg[key]["count"] += 1
    # Norms the court tagged on the decision card count even when the text was not readable.
    for t in doc.get("tagged") or []:
        base = None
        name = low(t["act"])
        if "սահմանադրություն" in name:
            base = constitution(doc.get("date"))
        else:
            base = r.code(name, doc.get("date"), name) or r.law(re.sub(r"^ՀՀ\s+", "", t["act"]))
        if base is None:
            continue
        act = r.act(base)
        for a in t["articles"]:
            if not a.get("number"):
                continue
            hit = [v for v in agg.values() if v["base"] == base and v["article"] == a["number"]]
            if hit:
                for v in hit:
                    v["tagged"] = True
                continue
            addr = address(act, a["number"], None, None, None) if act else None
            agg[(base, a["number"], None, None)] = {
                "base": base,
                "act_id": act["arlis_id"] if act else None,
                "article": a["number"],
                "part": None,
                "point": None,
                "address": addr[0] if addr else None,
                "edition_id": r.edition_at(act, doc.get("date")) if act and addr else None,
                "count": 0,
                "tagged": True,
            }
    doc["links"] = [[*k, v] for k, v in sorted(links.items())]
    return sorted(agg.values(), key=lambda v: (-v["tagged"], -v["count"]))


def decision_files():
    for src in ("cassation", "concourt"):
        d = PRACTICE / src
        if d.exists():
            yield from sorted(d.glob("*.json"), key=lambda p: (len(p.stem), p.stem))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=0)
    ap.add_argument("--show", action="store_true")
    ap.add_argument("--seed", type=int, default=9)
    args = ap.parse_args()
    r = Resolver()
    files = list(decision_files())
    if args.sample:
        random.Random(args.seed).shuffle(files)
        files = [f for f in files if json.loads(f.read_text("utf-8")).get("paragraphs")][: args.sample]
    by_norm: dict[int, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    total = in_set = 0
    tagged_total = tagged_found = 0
    for f in files:
        doc = json.loads(f.read_text("utf-8"))
        norms = link(doc, r)
        if args.show:
            print(f"\n== {doc['id']} {doc.get('case_number')} {doc.get('date')}")
            for x in find_refs(doc.get("paragraphs") or [], doc.get("date"), r):
                print(f"  {x['base']}: art {x.get('article')} p {x.get('part')} pt {x.get('point')} | …{x['context'][-45:]}⟨{x['raw']}⟩")
        for x in norms:
            total += 1
            if x["address"]:
                in_set += 1
            if x["tagged"]:
                tagged_total += 1
                tagged_found += x["count"] > 0
        if args.sample:
            continue
        doc["norms"] = norms
        f.write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
        for x in norms:
            if x["address"]:
                by_norm[x["act_id"]][x["article"]].append(
                    {
                        "id": doc["id"],
                        "part": x["part"],
                        "point": x["point"],
                        "count": x["count"],
                        "tagged": x["tagged"],
                        "edition_id": x["edition_id"],
                    }
                )
    print(
        f"{len(files)} decisions, {total} norms ({in_set} in the working set); "
        f"court-tagged articles found in the text: {tagged_found}/{tagged_total}"
    )
    if not args.sample:
        out = PRACTICE / "by_norm"
        out.mkdir(parents=True, exist_ok=True)
        for old in out.glob("*.json"):
            old.unlink()
        for act_id, arts in by_norm.items():
            (out / f"{act_id}.json").write_text(json.dumps(arts, ensure_ascii=False), "utf-8")
        print(f"by_norm: {len(by_norm)} acts -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
