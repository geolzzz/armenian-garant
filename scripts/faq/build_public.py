"""Step 11: the public set of editorial answers for the app (public/data/faq/).

    python3 -m scripts.faq.build_public

  questions.json   every question of faq/questions.json with its status ("auto_verified" or
                   "lawyer_approved" when a published answer exists, otherwise null: greyed)
  tree.json        faq/tree.json
  answers/{id}.json  only answers that passed the automatic check or were approved by a lawyer
                   (CLAUDE.md rule 1: an answer without a verified citation is not shown)
  by_article.json  "{arlis_id}:art{N}" -> ids of published answers citing that article
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"
PUB = REPO / "public" / "data" / "faq"
PUBLISHED = {"auto_verified", "lawyer_approved"}
# Internal working fields: why an answer was sent back, the AI reviewer's remarks, the lawyer's comment.
INTERNAL = {"fix_reasons", "review", "lawyer_comment"}


def main() -> int:
    qs = json.loads((FAQ / "questions.json").read_text("utf-8"))["questions"]
    answers = {}
    for p in sorted((FAQ / "answers").glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        if d.get("status") in PUBLISHED and d.get("norms"):
            answers[d["id"]] = d
    if (PUB / "answers").exists():
        shutil.rmtree(PUB / "answers")
    (PUB / "answers").mkdir(parents=True)
    by_article: dict[str, list[str]] = {}
    for qid, d in answers.items():
        d = {k: v for k, v in d.items() if k not in INTERNAL}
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
