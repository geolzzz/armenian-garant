"""Step 11: the public set of editorial answers for the app (public/data/faq/).

    python3 -m scripts.faq.build_public

  questions.json   every question of faq/questions.json with its status ("auto_verified" or
                   "lawyer_approved" when a published answer exists, otherwise null: greyed)
  tree.json        faq/tree.json
  answers/{id}.json  only answers that passed the automatic check or were approved by a lawyer
                   (CLAUDE.md rule 1: an answer without a verified citation is not shown)
  by_article.json  "{arlis_id}:art{N}" -> ids of published answers citing that article

An answer on a relocant topic carries "rf_compare" (step 16, scripts/compare/faq_rf.py): the cited
article compared with Russian law, only while that Armenian edition is still in force.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from scripts.common.lang import wrong_fields

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"
PUB = REPO / "public" / "data" / "faq"
PUBLISHED = {"auto_verified", "lawyer_approved"}
# Internal working fields: why an answer was sent back, the AI reviewer's remarks, the lawyer's comment.
INTERNAL = {"fix_reasons", "review", "lawyer_comment"}


def rf_compare(qid: str) -> dict | None:
    p = FAQ / "rf" / f"{qid}.json"
    if not p.exists():
        return None
    rf = json.loads(p.read_text("utf-8"))
    act = REPO / "public" / "data" / "acts" / f"{rf['address'].split(':')[0]}.json"
    if not act.exists():
        return None
    a = json.loads(act.read_text("utf-8"))
    if a.get("status") != "active" or (a.get("edition_valid") or {}).get("to"):
        return None  # a new edition: the comparison is redone, not shown against old text
    return {"address": rf["address"], "by_lang": rf["by_lang"], "generated_at": rf["generated_at"]}


def main() -> int:
    qs = json.loads((FAQ / "questions.json").read_text("utf-8"))["questions"]
    answers = {}
    for p in sorted((FAQ / "answers").glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        if d.get("status") in PUBLISHED and d.get("norms"):
            # A1: a field in the wrong language (answers written before the language check:
            # Armenian steps in Russian) sends the answer back instead of publishing it
            wrong = wrong_fields(d, ["short_answer", "full_answer", "steps", "caveats"]) + [
                f"norms.{x}" for x in wrong_fields({"why": [n.get("why") for n in d["norms"]]}, ["why"])]
            if wrong and d.get("status") == "auto_verified":
                d["status"] = "needs_fix"
                d["fix_reasons"] = [r for r in d.get("fix_reasons") or [] if not r.startswith("language:")] + \
                    [f"language: fields not in their language: {', '.join(wrong)}"]
                p.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")
                print(f"not published (language): {d['id']}: {', '.join(wrong[:4])}", file=sys.stderr)
                continue
            # A2: "checked automatically" needs both checks, quotes and statement-norm; an answer
            # the reviewer did not judge waits for the recheck
            if d["status"] == "auto_verified" and not (d.get("checks") or {}).get("footnotes"):
                print(f"not published (footnotes not checked): {d['id']}", file=sys.stderr)
                continue
            answers[d["id"]] = d
    if (PUB / "answers").exists():
        shutil.rmtree(PUB / "answers")
    (PUB / "answers").mkdir(parents=True)
    by_article: dict[str, list[str]] = {}
    for qid, d in answers.items():
        d = {k: v for k, v in d.items() if k not in INTERNAL}
        rf = rf_compare(qid)
        if rf:
            d["rf_compare"] = rf
        (PUB / "answers" / f"{qid}.json").write_text(json.dumps(d, ensure_ascii=False), "utf-8")
        for n in d["norms"]:
            art = ":".join(n["address"].split(":")[:2])
            if qid not in by_article.setdefault(art, []):
                by_article[art].append(qid)
    rows = [{
        "id": q["id"],
        "question": q["question"],
        "topic": q["topic"],
        "score": q["score"],
        "signals_count": q["signals_count"],
        "status": answers[q["id"]]["status"] if q["id"] in answers else None,
    } for q in qs]
    (PUB / "questions.json").write_text(json.dumps(rows, ensure_ascii=False), "utf-8")
    tree = FAQ / "tree.json"
    if tree.exists():
        shutil.copy(tree, PUB / "tree.json")
    (PUB / "by_article.json").write_text(json.dumps(by_article, ensure_ascii=False), "utf-8")
    print(f"{len(rows)} questions, {len(answers)} published answers, {len(by_article)} articles -> {PUB}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
