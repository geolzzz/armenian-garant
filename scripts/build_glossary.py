"""Legal glossary hy / ru / en (step 07) from ARLIS originals and their official translations.

1. Align: for every Armenian act in public/data with an official translation, pair the titles of
   its articles, chapters and sections by number (the translation keeps the numbering).
2. Extract: the model reads batches of aligned titles and lists the legal terms in each, in base
   form, as they appear in the official texts.
3. Aggregate: one entry per Armenian term with the translation variants and how often each was
   seen; frequency in the Armenian corpus; entries are marked disputed for manual review when
   the official translations disagree, when English came from the model, or when the term could
   not be found back in its source titles.

    python scripts/build_glossary.py [--limit-batches N] [--workers 4]

Writes glossary/terms.json. Needs a model (see scripts/llm.py).
"""

from __future__ import annotations

import argparse
import collections
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import llm  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ACTS = ROOT / "public" / "data" / "acts"
OUT = ROOT / "glossary" / "terms.json"
BATCH = 40

SYSTEM = """You build a legal glossary Armenian - Russian - English from the official texts of Armenian legislation.

You get numbered rows. Each row is the title of one article, chapter or section: the Armenian original and its official Russian translation, sometimes also the official English translation.

For each row, list the legal terms it contains: established legal concepts and names of institutions, documents, procedures, rights and obligations (for example: հայցային վաղեմություն = исковая давность = limitation period; աշխատանքային պայմանագիր = трудовой договор = employment contract). Skip ordinary words, verbs, numbers and phrases that are not terms.

Rules:
- hy: the term as written in the Armenian title, put in dictionary form (nominative singular, without the article -ը/-ն) when it is inflected.
- ru: the matching words of the official Russian title, in dictionary form (nominative). Do not retranslate: use the official wording.
- en: the matching words of the official English title if given; otherwise your own standard legal translation and set "en_ai": true.
- Lower case unless a proper name.
Reply with JSON only: {"terms": [{"row": 1, "hy": "...", "ru": "...", "en": "...", "en_ai": false}]}"""


def nodes(ns, out, prefix=""):
    for n in ns:
        out.append(n)
        nodes(n.get("children") or [], out)
    return out


def norm_hy(s: str) -> str:
    s = s.lower().replace("և", "եւ")
    s = re.sub(r"[«»\"'`՝։:,.;()\[\]]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def stem_re(term: str) -> re.Pattern:
    """Armenian words change their endings: match each word by its beginning."""
    parts = []
    for w in norm_hy(term).split():
        keep = max(3, len(w) - 2) if len(w) > 4 else len(w)
        parts.append(re.escape(w[:keep]) + r"\w*")
    return re.compile(r"(?<!\w)" + r"\s+".join(parts), re.U)


def aligned_rows():
    acts = {}
    for p in ACTS.glob("*.json"):
        d = json.loads(p.read_text("utf-8"))
        acts[d["arlis_id"]] = d
    rows, seen = [], set()
    for d in acts.values():
        if d["lang"] != "hy":
            continue
        tr = d.get("translations") or {}
        ru = acts.get(tr.get("ru"))
        if not ru:
            continue
        en = acts.get(tr.get("en"))
        key = lambda n: (n["kind"], n.get("number"))  # noqa: E731
        ru_by = {key(n): n for n in nodes(ru["structure"], [])}
        en_by = {key(n): n for n in nodes(en["structure"], [])} if en else {}
        for n in nodes(d["structure"], []):
            t_hy = (n.get("title") or "").strip()
            r = ru_by.get(key(n))
            t_ru = (r.get("title") or "").strip() if r else ""
            if not t_hy or not t_ru or n.get("status") == "repealed":
                continue
            if norm_hy(t_hy) in seen:
                continue
            seen.add(norm_hy(t_hy))
            e = en_by.get(key(n))
            rows.append({
                "hy": t_hy, "ru": t_ru, "en": (e.get("title") or "").strip() if e else "",
                "act": d["arlis_id"], "kind": n["kind"], "number": n.get("number"),
            })
    return rows, acts


def extract(batch):
    lines = []
    for i, r in enumerate(batch, 1):
        lines.append(f"{i}. hy: {r['hy']}\n   ru: {r['ru']}" + (f"\n   en: {r['en']}" if r["en"] else ""))
    res = llm.chat_json(SYSTEM, "\n".join(lines), max_tokens=12000)
    out = []
    for t in (res or {}).get("terms", []) if isinstance(res, dict) else []:
        try:
            row = batch[int(t["row"]) - 1]
        except (KeyError, ValueError, IndexError, TypeError):
            continue
        hy, ru = str(t.get("hy", "")).strip(), str(t.get("ru", "")).strip()
        if len(hy) < 3 or len(ru) < 3:
            continue
        out.append({"hy": hy, "ru": ru.lower(), "en": str(t.get("en", "")).strip().lower(),
                    "en_ai": bool(t.get("en_ai")) or not row["en"], "row": row})
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit-batches", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    rows, acts = aligned_rows()
    batches = [rows[i : i + BATCH] for i in range(0, len(rows), BATCH)]
    if args.limit_batches:
        batches = batches[: args.limit_batches]
    print(f"aligned titles: {len(rows)}, batches: {len(batches)}", file=sys.stderr)

    found = []
    with ThreadPoolExecutor(args.workers) as ex:
        for i, part in enumerate(ex.map(extract, batches), 1):
            found.extend(part)
            if i % 10 == 0:
                print(f"  {i}/{len(batches)} batches, {len(found)} raw terms", file=sys.stderr)

    # Aggregate by the Armenian term.
    entries: dict[str, dict] = {}
    for t in found:
        k = norm_hy(t["hy"])
        e = entries.setdefault(k, {"hy": t["hy"], "ru": collections.Counter(), "en": collections.Counter(),
                                   "en_ai": collections.Counter(), "sources": [], "found_in_title": 0})
        e["ru"][t["ru"]] += 1
        if t["en"]:
            e["en"][t["en"]] += 1
            e["en_ai"][t["en"]] += int(t["en_ai"])
        if len(e["sources"]) < 5:
            e["sources"].append({"act": t["row"]["act"], "kind": t["row"]["kind"], "number": t["row"]["number"]})
        e["found_in_title"] += bool(stem_re(t["hy"]).search(norm_hy(t["row"]["hy"])))

    # Frequency in the Armenian corpus (all texts of the working set).
    corpus = []
    for d in acts.values():
        if d["lang"] == "hy":
            corpus.append(norm_hy(json.dumps([d.get("structure"), d.get("parts")], ensure_ascii=False)))
    corpus_text = "\n".join(corpus)

    out = []
    for k, e in entries.items():
        (ru, ru_n), *rest = e["ru"].most_common()
        en, en_n = (e["en"].most_common(1) or [("", 0)])[0]
        en_ai = bool(en) and e["en_ai"][en] == en_n
        reasons = []
        if rest and rest[0][1] >= max(1, 0.3 * ru_n):
            reasons.append("ru_variants")
        if en_ai:
            reasons.append("en_ai")
        if not e["found_in_title"]:
            reasons.append("not_in_source")
        out.append({
            "hy": e["hy"], "ru": ru, "en": en,
            "en_source": "ai" if en_ai else ("official" if en else None),
            "variants": {"ru": [v for v, _ in rest[:4]]} if rest else {},
            "seen": sum(e["ru"].values()),
            "freq": len(stem_re(e["hy"]).findall(corpus_text)),
            "disputed": bool(reasons),
            "review": reasons,
            "sources": e["sources"],
        })
    out.sort(key=lambda x: (-x["freq"], x["hy"]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "generated_from": "public/data: ARLIS originals and official translations (article/chapter titles)",
        "model": llm.MODEL,
        "count": len(out),
        "disputed": sum(x["disputed"] for x in out),
        "terms": out,
    }, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print(f"terms: {len(out)}, disputed: {sum(x['disputed'] for x in out)} -> {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
