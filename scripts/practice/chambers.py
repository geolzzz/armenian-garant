"""Chamber of the Court of Cassation of a decision (fix-review-01, A3).

The source of truth is the header of the decision itself:
  "Հայաստանի Հանրապետության վճռաբեկ դատարանի քաղաքացիական և վարչական պալատը (այսուհետ՝ …)".
The text is read with whitespace collapsed first: in the PDF text a line break inside the name
(«քաղաքացիական և\\nվարչական պալատը») used to hide "civil and administrative" and leave only
"administrative" to match, which is how bankruptcy case ՍնԴ/0276/04/19 became "administrative".

The site gives no chamber: every decision URL has the same section ("civil-cases"; the site
ignores the category), so there is nothing to compare the header with but the case number.

The chambers changed over time (dates as observed in the headers of 3 606 decisions):
  until mid-2022   criminal; civil and administrative (one chamber);
  from 2022-09     criminal; civil; administrative;
  from 2023-01     the anti-corruption chamber as well.
A decision without a readable header (no text, or a PDF with a broken font) gets its chamber
from the case number's category code and the date; such a guess is marked source="case_number".

Usage: python3 -m scripts.practice.chambers [--dry-run]   recomputes data/processed/practice/cassation
"""
from __future__ import annotations

import argparse
import json
import random
import re
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CASS = REPO / "data" / "processed" / "practice" / "cassation"
REPORT = REPO / "reports" / "chambers.md"

NAMES = {
    "քրեական": "criminal",
    "քաղաքացիական և վարչական": "civil_admin",
    "քաղաքացիական եւ վարչական": "civil_admin",
    "քաղաքացիական": "civil",
    "վարչական": "administrative",
    "հակակոռուպցիոն": "anticorruption",
}
# Periods in which a chamber existed, by the headers; a header outside its period goes to the report.
PERIODS = {
    "criminal": ("0000", "9999"),
    "civil_admin": ("0000", "2022-08-31"),
    "civil": ("2022-07-01", "9999"),
    "administrative": ("2022-07-01", "9999"),
    "anticorruption": ("2022-07-01", "9999"),
}
SPLIT = "2022-07-01"  # the civil and administrative chamber was divided between July and September 2022
CIVIL_CODES = {"02", "03", "04", "16", "17"}
ADMIN_CODES = {"05"}


def _flat(text: str) -> str:
    t = re.sub(r"\s+", " ", text)
    # PDF columns interleave the case line into the header: "քաղաքացիական գործ թիվ ԵԿԴ/1112/02/09".
    t = re.sub(r"(?:քաղաքացիական|վարչական|քրեական|սնանկության)\s+գործ\s+թիվ\s+\S+", " ", t, flags=re.I)
    return re.sub(r"\d{4}\s*թ\.?", " ", t)


def from_header(text: str) -> str | None:
    """The chamber named in the header, or None. Header formulas: "… պալատը (այսուհետ՝ …)",
    "… քաղաք Երևանում ՀՀ Վճռաբեկ դատարանի հակակոռուպցիոն պալատի …" (the place of the sitting),
    then "… պալատը/պալատն" in the opening; a genitive "պալատի" elsewhere is a mention, not a header."""
    t = _flat(text[:15000])
    ms = list(re.finditer(r"վճռաբեկ\s+դատարանի\s+((?:[\w֊-]+\s+){1,6}?)պալատ\S*\s*\(\s*այսուհետ", t, re.I)) or \
        list(re.finditer(r"(?:քաղաք\s*|ք\.\s*)Երևան(?:ում)?\s+(?:ՀՀ\s+|Հայաստանի\s+Հանրապետության\s+)?վճռաբեկ\s+դատարանի\s+"
                         r"((?:[\w֊-]+\s+){1,6}?)պալատ", t, re.I)) or \
        list(re.finditer(r"վճռաբեկ\s+դատարանի\s+((?:[\w֊-]+\s+){1,6}?)պալատ(?:ը|ն)(?![\w])", t[:5000], re.I))
    for m in ms:
        name = re.sub(r"\s+", " ", m.group(1)).strip().lower()
        if name in NAMES:
            return NAMES[name]
    # The anti-corruption chamber names its bench: "… հակակոռուպցիոն պալատի կոռուպցիոն հանցագործությունների …".
    if re.search(r"վճռաբեկ\s+դատարանի\s+հակակոռուպցիոն\s+պալատի\s+կոռուպցիոն", t[:8000], re.I) or \
            re.search(r"հակակոռուպցիոն\s+պալատ(?:ը|ն)(?![\w])", t[:5000], re.I):
        return "anticorruption"
    return None


def from_case_number(case_number: str | None, date: str | None) -> str | None:
    m = re.search(r"/(\d{2})/\d{2}$", case_number or "")
    if not m:
        return None
    code, before = m.group(1), (date or "9999") < SPLIT
    if code in CIVIL_CODES:
        return "civil_admin" if before else "civil"
    if code in ADMIN_CODES:
        return "civil_admin" if before else "administrative"
    # criminal codes; an anti-corruption case cannot be told from a criminal one by the number
    return "criminal"


def resolve(text: str, case_number: str | None, date: str | None, tagged_acts: str = "") -> tuple[str, str]:
    """(chamber, source) where source is "header", "case_number" or "acts"."""
    h = from_header(text)
    if h:
        return h, "header"
    c = from_case_number(case_number, date)
    if c:
        return c, "case_number"
    before = (date or "9999") < SPLIT
    if "Քրեական" in tagged_acts:
        return "criminal", "acts"
    if "Վարչական" in tagged_acts:
        return ("civil_admin" if before else "administrative"), "acts"
    return ("civil_admin" if before else "civil"), "acts"


def out_of_period(chamber: str, date: str | None) -> bool:
    lo, hi = PERIODS.get(chamber, ("0000", "9999"))
    return bool(date) and not (lo <= date <= hi)


def snippet(text: str) -> str:
    t = _flat(text[:15000])
    m = re.search(r"վճռաբեկ\s+դատարանի\s+(?:[\w֊-]+\s+){1,6}?պալատ\S*", t, re.I)
    return t[max(0, m.start() - 20): m.end() + 5] if m else ""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    rows = []
    # The values before this fix, as published (the processed files may already be recomputed).
    pub = REPO / "public" / "data" / "practice" / "index.json"
    before = {x["id"]: x.get("chamber") for x in json.loads(pub.read_text("utf-8"))} if pub.exists() else {}
    for p in sorted(CASS.glob("*.json"), key=lambda p: int(p.stem)):
        d = json.loads(p.read_text("utf-8"))
        text = "\n".join(d.get("paragraphs") or [])
        acts = " ".join(t.get("act", "") for t in d.get("tagged") or [])
        new, src = resolve(text, d.get("case_number"), d.get("date"), acts)
        old = before.get(d["id"], d.get("chamber"))
        rows.append({"id": d["id"], "date": d.get("date"), "case": d.get("case_number"), "old": old, "new": new,
                     "source": src, "snippet": snippet(text) if src == "header" else "",
                     "period": out_of_period(new, d.get("date")) and src == "header"})
        if not args.dry_run and (d.get("chamber") != new or d.get("chamber_source") != src):
            d["chamber"], d["chamber_source"] = new, src
            p.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")

    changed = [r for r in rows if r["old"] != r["new"]]
    by_src = Counter(r["source"] for r in rows)
    matrix = Counter((r["old"], r["new"]) for r in changed)
    random.seed(13)
    # 40 decisions with a read header, spread over years and chambers, for the check by eye.
    pool = [r for r in rows if r["source"] == "header"]
    groups: dict[tuple, list] = {}
    for r in pool:
        groups.setdefault(((r["date"] or "")[:4], r["new"]), []).append(r)
    sample = [random.choice(v) for v in groups.values()]
    random.shuffle(sample)
    sample = sorted(sample[:40], key=lambda r: r["date"] or "")
    names = {"criminal": "քրեական", "civil_admin": "քաղաքացիական (?:և|եւ) վարչական", "civil": "(?<!և )(?<!եւ )քաղաքացիական",
             "administrative": "(?<!և )(?<!եւ )վարչական", "anticorruption": "հակակոռուպցիոն"}
    L = ["# Палата Кассационного суда (fix-review-01, A3)", "",
         f"Решений Кассационного суда: {len(rows)} (ещё решения КС — у них палаты нет). "
         f"Палата из шапки решения: {by_src['header']}, по номеру дела и дате (текста нет или он нечитаем): "
         f"{by_src['case_number']}, по применённым актам: {by_src['acts']}.", "",
         f"**Сменили палату: {len(changed)}.** Из них {sum(1 for r in changed if (r['old'], r['new']) == ('civil', 'civil_admin'))} — "
         "только новое имя ключа: старый ключ `civil` и так показывался как «гражданская и административная палата»; "
         "теперь `civil` — гражданская палата (с 2022 г.), `civil_admin` — гражданская и административная (до 2022 г.).", "",
         "| Было | Стало | Решений |", "|---|---|---|"]
    L += [f"| {o} | {n} | {c} |" for (o, n), c in matrix.most_common()]
    L += ["", "Итог по палатам: " + ", ".join(f"{k} {v}" for k, v in Counter(r["new"] for r in rows).most_common()), ""]
    odd = [r for r in rows if r["period"]]
    L += [f"## Палата в шапке вне периода её существования: {len(odd)}", ""]
    L += [f"- {r['id']} {r['date']} {r['case']}: {r['new']} «{r['snippet']}»" for r in odd[:50]]
    L += ["", "## Выборка 40 решений разных лет и палат: шапка ↔ палата", "",
          "| Решение | Дата | Дело | Палата | Шапка решения |", "|---|---|---|---|---|"]
    L += [f"| {r['id']} | {r['date']} | {r['case']} | {r['new']} | {r['snippet']} |" for r in sample]
    ok = sum(1 for r in sample if names.get(r["new"], "") and re.search(names[r["new"]] + r"\s+պալատ", r["snippet"].lower()))
    L += ["", f"Совпадение палаты с названием в шапке в выборке: {ok} из {len(sample)}."]
    if not args.dry_run:
        REPORT.parent.mkdir(exist_ok=True)
        REPORT.write_text("\n".join(L) + "\n", "utf-8")
    print("\n".join(L[2:5]))
    print(f"sample: {ok}/{len(sample)}, out of period: {len(odd)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
