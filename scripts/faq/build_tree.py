"""Step 11.1: tree of situations Sphere -> Topic (-> Subtopic) -> Situation from faq/questions.json.

    NVIDIA_API_KEY=... python3 -m scripts.faq.build_tree [--top 400]

The model groups the questions into spheres and topics, names every node in hy/ru/en; a topic with
more than 15 questions is split into subtopics by a second request. Situations are the questions
themselves (their ids). Output: faq/tree.json
  {"spheres": [{"id", "title": {hy,ru,en}, "children": [{"id", "title", "children"?: [...],
                "questions": [question ids]}]}]}
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from scripts import llm

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"

TREE_SYSTEM = """You organise frequent legal questions about the law of the Republic of Armenia into a tree of situations for a legal reference service, like the table of contents of a practical handbook: Sphere -> Topic -> Situation. A situation is one question.

You get numbered questions (Russian wording, with a rough topic label). Build the tree:
- 6-14 spheres (for example: labour relations; foreigners: residence and work; companies and entrepreneurs; taxes; real estate and lease; family and inheritance; consumers; debts and enforcement; road traffic and insurance; personal data; courts and procedure).
- In each sphere 3-15 topics; in each topic 3-15 questions where possible. Name the topics by the legal institution or life situation (for example "Dismissal", "Lease", "Turnover tax"), not by the type of question.
- Every question goes to exactly one topic. Do not drop any.
- Give each sphere and topic a short id of latin letters and hyphens (for example "labour", "dismissal") and a title in Armenian ("hy"), Russian ("ru") and English ("en").
Reply with JSON only: {"spheres": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}, "topics": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}, "questions": [1, 2, 3]}]}]}"""

SPLIT_SYSTEM = """A topic of a legal handbook on Armenian law has too many questions. Split it into 2-6 subtopics of 3-15 questions each, by legal institution or life situation. Every question goes to exactly one subtopic. Give each subtopic an id (latin letters and hyphens) and a title in Armenian ("hy"), Russian ("ru") and English ("en").
Reply with JSON only: {"subtopics": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}, "questions": [1, 2]}]}"""


def slug(s: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", s.lower()))[:40] or "node"


def title_ok(t) -> bool:
    return isinstance(t, dict) and all(isinstance(t.get(k), str) and t[k].strip() for k in ("hy", "ru", "en"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=400)
    args = ap.parse_args()
    qs = json.loads((FAQ / "questions.json").read_text("utf-8"))["questions"][: args.top]
    lines = [f"{i + 1}. [{q['topic']}] {q['question']['ru']}" for i, q in enumerate(qs)]
    data = llm.chat_json(TREE_SYSTEM, "\n".join(lines), max_tokens=24000, effort="medium")
    if not data or not data.get("spheres"):
        print("the model returned no tree", file=sys.stderr)
        return 1

    placed: set[int] = set()
    spheres = []
    used_ids: set[str] = set()

    def uniq(s: str) -> str:
        base, n, out = slug(s), 2, slug(s)
        while out in used_ids:
            out, n = f"{base}-{n}", n + 1
        used_ids.add(out)
        return out

    for sp in data["spheres"]:
        if not title_ok(sp.get("title")):
            continue
        node = {"id": uniq(sp.get("id") or sp["title"]["en"]), "title": sp["title"], "children": []}
        for tp in sp.get("topics", []):
            nums = [int(x) - 1 for x in tp.get("questions", []) if str(x).isdigit() and 0 < int(x) <= len(qs)]
            nums = [n for n in nums if n not in placed]
            if not nums or not title_ok(tp.get("title")):
                continue
            placed.update(nums)
            topic = {"id": uniq(tp.get("id") or tp["title"]["en"]), "title": tp["title"], "questions": [qs[n]["id"] for n in nums]}
            if len(nums) > 15:
                sub = llm.chat_json(SPLIT_SYSTEM, f"Topic: {tp['title']['ru']}\n\n" + "\n".join(
                    f"{j + 1}. {qs[n]['question']['ru']}" for j, n in enumerate(nums)), max_tokens=8000)
                children, got = [], set()
                for st in (sub or {}).get("subtopics", []):
                    ids = [nums[int(x) - 1] for x in st.get("questions", []) if str(x).isdigit() and 0 < int(x) <= len(nums)]
                    ids = [n for n in ids if n not in got]
                    if ids and title_ok(st.get("title")):
                        got.update(ids)
                        children.append({"id": uniq(st.get("id") or st["title"]["en"]), "title": st["title"],
                                         "questions": [qs[n]["id"] for n in ids]})
                rest = [n for n in nums if n not in got]
                if children:
                    if rest:  # the model left some out: they stay directly in the topic
                        topic["questions"] = [qs[n]["id"] for n in rest]
                    else:
                        topic.pop("questions")
                    topic["children"] = children
            node["children"].append(topic)
        if node["children"]:
            spheres.append(node)

    missing = [i for i in range(len(qs)) if i not in placed]
    if missing:
        other = {"id": uniq("other"), "title": {"hy": "Այլ հարցեր", "ru": "Другие вопросы", "en": "Other questions"},
                 "children": [{"id": uniq("other-questions"),
                               "title": {"hy": "Այլ հարցեր", "ru": "Другие вопросы", "en": "Other questions"},
                               "questions": [qs[n]["id"] for n in missing]}]}
        spheres.append(other)
    tree = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "generated_by": llm.MODEL,
        "questions": len(qs),
        "spheres": spheres,
    }
    (FAQ / "tree.json").write_text(json.dumps(tree, ensure_ascii=False, indent=1), "utf-8")
    topics = sum(len(s["children"]) for s in spheres)
    print(f"{len(spheres)} spheres, {topics} topics, {len(missing)} questions unplaced by the model -> faq/tree.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
