"""Language of the AI texts already generated (fix-review-01, A1).

Editorial answers (faq/answers) and the "Briefly" annotations (public/data/briefs): every "ru"
field must be Russian, every "en" field English, every "hy" field Armenian (quotes aside).
Usage: python3 -m scripts.verify.lang_check [--list]   exit code 1 if any field is off.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from scripts.common.lang import wrong_fields

ROOT = Path(__file__).resolve().parents[2]


def scan() -> dict[str, list[str]]:
    bad = {}
    for p in sorted((ROOT / "faq" / "answers").glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        norms = [n.get("why") for n in d.get("norms") or []]
        w = wrong_fields(d, ["short_answer", "full_answer", "steps", "caveats"]) + \
            [f"norms.{x}" for x in wrong_fields({"why": norms}, ["why"])]
        if w:
            bad[f"faq/{p.stem}"] = w
    for p in sorted((ROOT / "public" / "data" / "briefs").glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        w = wrong_fields(d, ["summary"]) + wrong_fields({"why": [k.get("why") for k in d.get("key_articles") or []]}, ["why"])
        if w:
            bad[f"brief/{p.stem}"] = w
    return bad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()
    bad = scan()
    print(f"texts with a field in the wrong language: {len(bad)}")
    for k, v in bad.items():
        if args.list or len(bad) <= 30:
            print(f"  {k}: {', '.join(v)}")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
