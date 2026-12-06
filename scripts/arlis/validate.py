"""Checks for parsed acts (step 01, section 4).

Library use (parse_structure.py calls it for every act):
    issues = check_act(act, parse_result)

CLI:
    python scripts/arlis/validate.py                 # summary of data/processed/parse_report.json
    python scripts/arlis/validate.py --ids 165004 1  # re-parse these docs from the dump and print issues
    python scripts/arlis/validate.py --references    # the reference codes from prompts/01

Checks:
  - article numbering has no gaps (an article that is kept but marked repealed is not a gap);
  - the parts/points/notes of every article add up to the article's source text (letters compared);
  - no empty articles;
  - a law or code with a body but no articles found is flagged.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.arlis.textparse import REPEALED_RE, ParseResult, flatten_parts  # noqa: E402

PROCESSED = ROOT / "data" / "processed"
_NON_LETTER = re.compile(r"[\W\d_]+", re.UNICODE)

# Reference acts from prompts/01: base act ids (all editions share them) and how to recognise them.
REFERENCES = {
    "29": "Civil Code (ՀՕ-239)",
    "120057": "Civil Procedure Code 2018 (ՀՕ-110-Ն)",
    "51": "Labour Code (ՀՕ-124-Ն)",
    "109017": "Tax Code 2016 (ՀՕ-165-Ն)",
    "153080": "Criminal Code 2021 (ՀՕ-199-Ն)",
    "87705": "Administrative Procedure Code 2013 (ՀՕ-139-Ն)",
    "NLA": "Law on Normative Legal Acts (ՀՕ-180-Ն, 2018)",
}


def _letters(s: str) -> str:
    return _NON_LETTER.sub("", s).lower()


def iter_articles(nodes):
    for n in nodes:
        if n["kind"] == "article":
            yield n
        else:
            yield from iter_articles(n.get("children", []))


def _ordered_text(parts: list[dict]) -> list[str]:
    out: list[str] = []
    for p in parts:
        out.append(p.get("text", ""))
        for pt in p.get("points", []):
            out.append(pt["text"])
            for sp in pt.get("subpoints", []):
                out.append(sp["number"] + sp["text"])
    return out


def _base(number: str) -> int | None:
    head = number.split(".")[0]
    return int(head) if head.isdigit() else None


def check_act(act: dict, res: ParseResult | None = None) -> list[dict]:
    issues: list[dict] = []
    arts = list(iter_articles(act.get("structure", [])))

    # Walk the tree in document order; a gap is fine when a repealed chapter/section lies in it.
    events: list[tuple[str, dict]] = []

    def walk(nodes):
        for n in nodes:
            if n["kind"] == "article":
                events.append(("article", n))
            else:
                label = " ".join([n.get("title", "")] + n.get("intro", []))
                if REPEALED_RE.search(label) and not any(True for _ in iter_articles(n.get("children", []))):
                    events.append(("repealed_node", n))
                walk(n.get("children", []))

    walk(act.get("structure", []))
    prev = None
    repealed_between = False
    for kind, n in events:
        if kind == "repealed_node":
            repealed_between = True
            continue
        b = _base(n["number"])
        if b is None:
            continue
        if prev is not None and b > prev + 1 and not repealed_between:
            issues.append({"check": "numbering_gap", "detail": f"article {prev} -> {b}"})
        if prev is None and b > 1:
            issues.append({"check": "numbering_start", "detail": f"first article is {b}"})
        prev = b if prev is None or b > prev else prev
        repealed_between = False

    for a in arts:
        texts = flatten_parts(a.get("parts", []))
        if not "".join(texts).strip() and a.get("status") != "repealed":
            issues.append({"check": "empty_article", "detail": f"article {a['number']}"})
        raw = a.get("_raw")
        if raw is not None:
            got = _letters("".join(_ordered_text(a.get("parts", []))))
            want = _letters("".join(line for line in raw if line not in a.get("notes", [])))
            if got != want:
                issues.append({"check": "text_mismatch", "detail": f"article {a['number']}: {len(got)} vs {len(want)} letters"})

    if act.get("_has_body") and not arts and act.get("type") in ("law", "code", "constitution") and act.get("lang") == "hy":
        if not act.get("parts"):
            issues.append({"check": "no_articles", "detail": "law/code body without articles"})
    return issues


# ------------------------------------------------------------------- CLI


def _summary() -> int:
    rep = json.loads((PROCESSED / "parse_report.json").read_text("utf-8"))
    s = rep["summary"]
    print(json.dumps(s, ensure_ascii=False, indent=2))
    return 0


def _reparse(ids: list[str]) -> dict[str, tuple[dict, ParseResult]]:
    from scripts.arlis.parse_structure import load_dump_bodies, build_act, load_context

    ctx = load_context()
    out = {}
    for uid, rec in load_dump_bodies(set(ids)).items():
        act, res = build_act(rec, ctx, keep_raw=True)
        out[uid] = (act, res)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ids", nargs="*")
    ap.add_argument("--references", action="store_true")
    args = ap.parse_args()

    if args.references:
        ctx_ids = json.loads((PROCESSED / "parse_report.json").read_text("utf-8"))["references"]
        print(json.dumps(ctx_ids, ensure_ascii=False, indent=2))
        return 0 if all(not r.get("issues") for r in ctx_ids.values()) else 1
    if args.ids:
        for uid, (act, res) in _reparse(args.ids).items():
            issues = check_act(act, res)
            print(f"== {uid} {act['title'][:80]}  articles={sum(1 for _ in iter_articles(act['structure']))} issues={len(issues)}")
            for i in issues[:50]:
                print("  ", i["check"], i["detail"])
            for w in res.warnings[:20]:
                print("   warning:", w)
        return 0
    return _summary()


if __name__ == "__main__":
    sys.exit(main())
