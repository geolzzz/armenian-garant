"""Step 11.1: tree of situations Sphere -> Topic (-> Subtopic) -> Situation from faq/questions.json.

    NVIDIA_API_KEY=... python3 -m scripts.faq.build_tree [--top 400] [--sphere foreigners ...]

--sphere rebuilds only the named spheres and keeps the rest of faq/tree.json as it is.
"Other questions" may hold at most 10% of a sphere (fix-review-01, B6): a reply that leaves more
questions out is asked again, and what is still left is offered to the model once more to place
into the topics made (or one or two new ones).

Spheres are the topics of step 10 (titles in hy/ru/en below); the model groups the questions of each
sphere into topics and names them in hy/ru/en (one request per sphere); a topic with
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

# Spheres are the topics of step 10; the model groups the questions of each sphere into topics.
SPHERES = {
    "labour": {"hy": "Աշխատանքային հարաբերություններ", "ru": "Трудовые отношения", "en": "Employment"},
    "foreigners": {"hy": "Օտարերկրացիներ. կացություն, աշխատանք, քաղաքացիություն", "ru": "Иностранцы: ВНЖ, работа, гражданство", "en": "Foreigners: residence, work, citizenship"},
    "company": {"hy": "Ընկերություններ և անհատ ձեռնարկատերեր", "ru": "Компании и ИП", "en": "Companies and sole entrepreneurs"},
    "tax": {"hy": "Հարկեր", "ru": "Налоги", "en": "Taxes"},
    "property": {"hy": "Անշարժ գույք և վարձակալություն", "ru": "Недвижимость и аренда", "en": "Real estate and lease"},
    "family": {"hy": "Ընտանիք և ժառանգություն", "ru": "Семья и наследство", "en": "Family and inheritance"},
    "consumer": {"hy": "Սպառողների իրավունքներ", "ru": "Права потребителей", "en": "Consumer rights"},
    "debt": {"hy": "Պարտքեր և հարկադիր կատարում", "ru": "Долги и взыскание", "en": "Debts and enforcement"},
    "traffic": {"hy": "Ճանապարհային երթևեկություն և ապահովագրություն", "ru": "Дороги, ДТП и страхование", "en": "Road traffic and insurance"},
    "data": {"hy": "Անձնական տվյալներ", "ru": "Персональные данные", "en": "Personal data"},
    "court": {"hy": "Դատարան և դատավարություն", "ru": "Суд и процесс", "en": "Courts and procedure"},
    "other": {"hy": "Օրենսդրության վերջին փոփոխություններ և այլ հարցեր", "ru": "Новое в законодательстве и другие вопросы", "en": "Recent changes in legislation and other questions"},
}

TOPICS_SYSTEM = """You organise frequent legal questions about the law of the Republic of Armenia into the table of contents of a practical handbook: Sphere -> Topic -> Situation, where a situation is one question.

You get the sphere and its numbered questions (Russian wording). Group them into topics:
- 3-15 questions in a topic where possible; with fewer than 6 questions make one or two topics.
- Name a topic by the legal institution or life situation (for example "Dismissal", "Lease of housing", "Turnover tax"), not by the type of question.
- Every question goes to exactly one topic. Do not drop any.
- Give each topic a short id of latin letters and hyphens and a title in Armenian ("hy"), Russian ("ru") and English ("en").
Reply with JSON only: {"topics": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}, "questions": [1, 2, 3]}]}"""

SPLIT_SYSTEM = """A topic of a legal handbook on Armenian law has too many questions. Split it into 2-6 subtopics of 3-15 questions each, by legal institution or life situation. Every question goes to exactly one subtopic. Give each subtopic an id (latin letters and hyphens) and a title in Armenian ("hy"), Russian ("ru") and English ("en").
Reply with JSON only: {"subtopics": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}, "questions": [1, 2]}]}"""


PLACE_SYSTEM = """A legal handbook on Armenian law has a sphere with topics; some questions were not placed in any topic.
Put every listed question into one of the given topics (by its id), or into a new topic when none fits
(give a new topic an id of latin letters and hyphens and a title in Armenian "hy", Russian "ru" and English "en").
Reply with JSON only: {"placed": [{"question": 1, "topic": "topic-id"}], "new_topics": [{"id": "...", "title": {"hy": "...", "ru": "...", "en": "..."}}]}"""

OTHER_SHARE = 0.10


def slug(s: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", s.lower()))[:40] or "node"


def title_ok(t) -> bool:
    """Three non-empty titles, each in its own script: no replacement characters, no Cyrillic in
    the Armenian title, no Armenian in the others (the model sometimes mixes scripts)."""
    if not (isinstance(t, dict) and all(isinstance(t.get(k), str) and t[k].strip() for k in ("hy", "ru", "en"))):
        return False
    if any("\ufffd" in t[k] for k in ("hy", "ru", "en")):
        return False
    return not re.search(r"[А-яЁёІіЇїЄє]", t["hy"]) and not re.search(r"[\u0531-\u0587]", t["ru"] + t["en"])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=400)
    ap.add_argument("--sphere", nargs="*", default=[])
    args = ap.parse_args()
    qs = json.loads((FAQ / "questions.json").read_text("utf-8"))["questions"][: args.top]
    by_sphere: dict[str, list[int]] = {}
    for i, q in enumerate(qs):
        by_sphere.setdefault(q["topic"] if q["topic"] in SPHERES else "other", []).append(i)

    placed: set[int] = set()
    used_ids: set[str] = set()

    def uniq(s: str) -> str:
        base, n, out = slug(s), 2, slug(s)
        while out in used_ids:
            out, n = f"{base}-{n}", n + 1
        used_ids.add(out)
        return out

    def covered(reply, n: int) -> int:
        return len({int(x) for tp in (reply or {}).get("topics", []) if title_ok(tp.get("title"))
                    for x in tp.get("questions", []) if str(x).isdigit() and 0 < int(x) <= n})

    def ask(sphere: str):
        """The model's topics; asked again (up to 3 times) when it leaves more than 10% out."""
        nums = by_sphere[sphere]
        lines = [f"{j + 1}. {qs[n]['question']['ru']}" for j, n in enumerate(nums)]
        best = None
        for attempt in range(3):
            reply = llm.chat_json(TOPICS_SYSTEM, f"Sphere: {SPHERES[sphere]['ru']}\n\n" + "\n".join(lines),
                                  max_tokens=8000, temperature=0.2 + 0.15 * attempt)
            if covered(reply, len(nums)) > covered(best, len(nums)):
                best = reply
            if covered(best, len(nums)) >= (1 - OTHER_SHARE) * len(nums):
                break
            print(f"{sphere}: the model placed {covered(reply, len(nums))} of {len(nums)}, asking again", flush=True)
        return best

    def place_rest(sphere: str, node: dict, rest: list[int]) -> list[int]:
        """Offer the questions left out to the model once more; returns those still unplaced."""
        topics = {t["id"]: t for t in node["children"]}
        user = "Topics:\n" + "\n".join(f"- {t['id']}: {t['title']['ru']}" for t in node["children"]) + \
            "\n\nQuestions:\n" + "\n".join(f"{j + 1}. {qs[n]['question']['ru']}" for j, n in enumerate(rest))
        reply = llm.chat_json(PLACE_SYSTEM, f"Sphere: {SPHERES[sphere]['ru']}\n\n{user}", max_tokens=4000) or {}
        for nt in reply.get("new_topics") or []:
            if isinstance(nt, dict) and title_ok(nt.get("title")) and nt.get("id") and nt["id"] not in topics:
                t = {"id": uniq(nt["id"]), "title": nt["title"], "questions": []}
                topics[nt["id"]] = t
                node["children"].append(t)
        left = list(rest)
        for pl in reply.get("placed") or []:
            q, tid = str(pl.get("question", "")), pl.get("topic")
            if q.isdigit() and 0 < int(q) <= len(rest) and tid in topics and rest[int(q) - 1] in left:
                n = rest[int(q) - 1]
                topics[tid].setdefault("questions", []).append(qs[n]["id"])
                left.remove(n)
        node["children"] = [t for t in node["children"] if t.get("questions") or t.get("children")]
        return left

    from concurrent.futures import ThreadPoolExecutor
    old = json.loads((FAQ / "tree.json").read_text("utf-8")) if args.sphere and (FAQ / "tree.json").exists() else None
    keep = {s["id"]: s for s in (old or {}).get("spheres", []) if s["id"] not in args.sphere}
    if old:
        def walk(n):
            used_ids.add(n["id"])
            for c in n.get("children", []):
                walk(c)
        for s in keep.values():
            walk(s)
    order = [s for s in SPHERES if s in by_sphere and s not in keep]
    with ThreadPoolExecutor(4) as ex:
        replies = dict(zip(order, ex.map(ask, order)))

    spheres = []
    for sphere in order:
        nums = by_sphere[sphere]
        used_ids.add(sphere)
        node = {"id": sphere, "title": SPHERES[sphere], "children": []}
        got: set[int] = set()
        for tp in (replies[sphere] or {}).get("topics", []):
            ids = [nums[int(x) - 1] for x in tp.get("questions", []) if str(x).isdigit() and 0 < int(x) <= len(nums)]
            ids = [n for n in ids if n not in got]
            if not ids or not title_ok(tp.get("title")):
                continue
            got.update(ids)
            topic = {"id": uniq(tp.get("id") or tp["title"]["en"]), "title": tp["title"], "questions": [qs[n]["id"] for n in ids]}
            if len(ids) > 15:
                sub = llm.chat_json(SPLIT_SYSTEM, f"Topic: {tp['title']['ru']}\n\n" + "\n".join(
                    f"{j + 1}. {qs[n]['question']['ru']}" for j, n in enumerate(ids)), max_tokens=8000)
                children, sgot = [], set()
                for st in (sub or {}).get("subtopics", []):
                    sids = [ids[int(x) - 1] for x in st.get("questions", []) if str(x).isdigit() and 0 < int(x) <= len(ids)]
                    sids = [n for n in sids if n not in sgot]
                    if sids and title_ok(st.get("title")):
                        sgot.update(sids)
                        children.append({"id": uniq(st.get("id") or st["title"]["en"]), "title": st["title"],
                                         "questions": [qs[n]["id"] for n in sids]})
                if children:
                    rest = [n for n in ids if n not in sgot]
                    topic["children"] = children
                    if rest:
                        topic["questions"] = [qs[n]["id"] for n in rest]
                    else:
                        topic.pop("questions")
            node["children"].append(topic)
        rest = [n for n in nums if n not in got]
        if rest and node["children"]:
            rest = place_rest(sphere, node, rest)
            got.update(n for n in nums if n not in rest)
        if rest:  # questions the model left out stay in the sphere under "Other questions"
            node["children"].append({"id": uniq(f"{sphere}-other"), "title": {"hy": "Այլ հարցեր", "ru": "Другие вопросы", "en": "Other questions"},
                                     "questions": [qs[n]["id"] for n in rest]})
            got.update(rest)
        placed.update(got)
        spheres.append(node)

    if keep:
        for s in keep.values():
            def ids(n):
                return set(n.get("questions", [])) | {q for c in n.get("children", []) for q in ids(c)}
            have = ids(s)
            placed.update(i for i, q in enumerate(qs) if q["id"] in have)
        by_id = {s["id"]: s for s in spheres} | keep
        spheres = [by_id[s] for s in list(SPHERES) + [k for k in keep if k not in SPHERES] if s in by_id]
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
