"""Step 10: cluster raw signals into canonical questions, score them, attach related acts.

    NVIDIA_API_KEY=... python3 -m scripts.faq.build_questions [--search http://localhost:3123]

Input:  faq/raw_signals.json (scripts/faq/signals.py), public/data/changes.json
Output: faq/questions.json  {id, question{hy,ru,en}, topic, score, signals_count, sources[],
                             related_acts[], keywords, recent_change}

1. Signals are grouped by topic and sent to the model in chunks; it merges similar ones into
   canonical questions (hy/ru/en) and lists the signal numbers each one covers. Signals that are
   not legal questions about Armenia are dropped by the model.
2. Recent amendments in our base (last 12 months) give 1-2 "what changed for ..." questions per act.
3. A second pass per topic merges duplicates produced by different chunks.
4. Related acts: the model's Armenian keywords go to our own search (step 04, /api/search).
5. Score 0-100: independent signals (distinct sources), variety of languages and signal types,
   an official FAQ among them, and a link to a recent amendment of a related act.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

from scripts import llm

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"

TOPICS = {
    "labour": "Трудовые отношения",
    "foreigners": "ВНЖ, работа и бизнес иностранцев",
    "company": "Регистрация и ведение компании",
    "tax": "Налоги ИП и ООО, налоги физлиц",
    "property": "Недвижимость и аренда",
    "family": "Семья и наследство",
    "consumer": "Защита прав потребителей",
    "debt": "Долги и взыскание, банкротство",
    "traffic": "ДТП, страхование, водители",
    "data": "Персональные данные",
    "court": "Суд и процесс (сроки, госпошлина, обжалование)",
    "other": "Другое",
}

CLUSTER_SYSTEM = """You prepare a list of frequent legal questions about the law of the Republic of Armenia for a legal reference service. You get numbered signals: search-engine suggestions, titles of guides and official FAQ pages, in Armenian, Russian or English, all from one topic.

Do this:
- Drop signals that are not a legal question a person could have about Armenian law (prices, opinions, travel tips, banks' marketing, other countries' law, names of people).
- A signal often names only a subject ("alimony amount", "employment contract sample", "residence permit documents"). Turn it into the concrete practical question(s) people have about that subject under Armenian law (who is entitled, how much, what deadline, which documents, what happens if ...). A subject that several signals mention usually hides 2-4 different questions: write each of them.
- Merge only signals that ask the same thing. Keep different situations apart (for example "dismissal for absence" and "resignation notice period" are two questions).
- Aim for 25-40 questions per list of signals; every question must be backed by at least one signal.
- Write each canonical question as a person would ask it, short and concrete, in three languages: "hy" (Armenian, the main text, ordinary words, not bureaucratic), "ru", "en". Do not answer it and do not name article numbers.
- "keywords": 3-6 Armenian words or short phrases the legislation itself would use for this matter (legal terms, not a paraphrase), for a keyword search in the texts of laws.
- "signals": the numbers of all signals the question covers (at least one).
- "topic": one of: TOPICS.
Reply with JSON only: {"questions": [{"hy": "...", "ru": "...", "en": "...", "keywords": ["..."], "signals": [1, 5], "topic": "..."}]}"""

CHANGE_SYSTEM = """You prepare frequent legal questions about recent changes in the law of the Republic of Armenia. For each act you get its title and the articles changed in the last months (number and title). Write 1 or 2 questions a lawyer, an accountant or an ordinary person would ask about what changed for them, in the form "What changed in ... for ...?" or a concrete practical question about the changed rule. Only use what the article titles say; do not invent the content of the change.

For each question give "hy" (Armenian, main), "ru", "en", "keywords" (3-6 Armenian legal terms from the article titles), "act_id" (as given) and "topic" (one of: TOPICS).
Reply with JSON only: {"questions": [{"hy": "...", "ru": "...", "en": "...", "keywords": ["..."], "act_id": 0, "topic": "..."}]}"""

MERGE_SYSTEM = """You get a numbered list of questions about Armenian law from one topic. Some ask the same thing in different words. Group the numbers of questions that ask the same thing (same situation, same legal issue). Questions about different situations stay apart. Reply with JSON only: {"groups": [[1, 7], [3, 4, 9]]} listing only groups of two or more."""

CHUNK = 110
FOREIGN_LAW = re.compile(r"\b(in|of) (Russia|the Russian Federation|Georgia|Kazakhstan|Belarus|Ukraine|the EU)\b", re.I)


def topics_line() -> str:
    return ", ".join(TOPICS)


def norm(s: str) -> str:
    return re.sub(r"[^\w]+", " ", s.lower()).strip()


def cluster_topic(topic: str, signals: list[dict]) -> list[dict]:
    """Canonical questions for the signals of one topic (indices refer to `signals`)."""
    out = []
    for start in range(0, len(signals), CHUNK):
        part = signals[start : start + CHUNK]
        lines = [f"{i + 1}. [{s['lang']}] {s['question']}" for i, s in enumerate(part)]
        user = f"Topic: {TOPICS.get(topic, topic)}\n\nSignals:\n" + "\n".join(lines)
        data = llm.chat_json(CLUSTER_SYSTEM.replace("TOPICS", topics_line()), user, max_tokens=16000)
        for q in (data or {}).get("questions", []):
            ids = [int(i) - 1 for i in q.get("signals", []) if str(i).isdigit() and 0 < int(i) <= len(part)]
            if not ids or not all(q.get(k) for k in ("hy", "ru", "en")):
                continue
            out.append({**q, "signal_objs": [part[i] for i in ids],
                        "topic": q.get("topic") if q.get("topic") in TOPICS else topic})
        print(f"  {topic}: chunk {start // CHUNK + 1} -> {len(out)} questions so far", flush=True)
    return out


def change_questions(changes: dict) -> list[dict]:
    by_act: dict[int, dict] = {}
    for it in changes.get("items", []):
        a = by_act.setdefault(it["act_id"], {"title": it["title"], "articles": set(), "date": it["date"]})
        if it.get("article"):
            a["articles"].add(it["article"])
        a["date"] = max(a["date"], it["date"])
    rows = []
    for act_id, a in by_act.items():
        titles = article_titles(act_id)
        arts = sorted(a["articles"], key=lambda x: [int(p) if p.isdigit() else 0 for p in re.split(r"\D+", x) if p])
        listed = [f"{n}. {titles.get(n, '')}".strip() for n in arts[:12]]
        rows.append((act_id, a, listed))
    out = []
    for start in range(0, len(rows), 8):
        part = rows[start : start + 8]
        user = "\n\n".join(
            f"act_id {act_id}: {a['title']} (changes dated up to {a['date']})\nChanged articles:\n"
            + ("\n".join(listed) or "(whole act)")
            for act_id, a, listed in part
        )
        data = llm.chat_json(CHANGE_SYSTEM.replace("TOPICS", topics_line()), user, max_tokens=12000)
        known = {act_id: a for act_id, a, _ in part}
        for q in (data or {}).get("questions", []):
            act_id = int(q.get("act_id") or 0)
            if act_id not in known or not all(q.get(k) for k in ("hy", "ru", "en")):
                continue
            sig = {"question": known[act_id]["title"], "lang": "hy", "type": "law_change",
                   "source": f"https://www.arlis.am/hy/acts/{act_id}", "date": known[act_id]["date"]}
            out.append({**q, "signal_objs": [sig], "change_act": act_id,
                        "topic": q.get("topic") if q.get("topic") in TOPICS else "other"})
        print(f"  changes: {start + len(part)}/{len(rows)} acts -> {len(out)} questions", flush=True)
    return out


def article_titles(act_id: int) -> dict[str, str]:
    path = REPO / "public" / "data" / "acts" / f"{act_id}.json"
    if not path.exists():
        return {}
    act = json.loads(path.read_text("utf-8"))
    out: dict[str, str] = {}

    def walk(nodes):
        for n in nodes or []:
            if n.get("kind") == "article":
                out[str(n.get("number"))] = n.get("title") or ""
            walk(n.get("children"))

    walk(act.get("structure"))
    return out


def merge_duplicates(topic: str, qs: list[dict]) -> list[dict]:
    if len(qs) < 2:
        return qs
    parent = list(range(len(qs)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # exact duplicates of the Russian wording first
    seen: dict[str, int] = {}
    for i, q in enumerate(qs):
        k = norm(q["ru"])
        if k in seen:
            parent[find(i)] = find(seen[k])
        else:
            seen[k] = i
    for start in range(0, len(qs), 150):
        part = list(range(start, min(len(qs), start + 150)))
        lines = [f"{j + 1}. {qs[i]['ru']}" for j, i in enumerate(part)]
        data = llm.chat_json(MERGE_SYSTEM, f"Topic: {TOPICS.get(topic, topic)}\n\n" + "\n".join(lines), max_tokens=6000)
        for g in (data or {}).get("groups", []):
            idx = [part[int(x) - 1] for x in g if str(x).isdigit() and 0 < int(x) <= len(part)]
            for i in idx[1:]:
                parent[find(i)] = find(idx[0])
    groups: dict[int, list[int]] = defaultdict(list)
    for i in range(len(qs)):
        groups[find(i)].append(i)
    out = []
    for members in groups.values():
        # keep the wording of the member with most signals; pool signals and keywords
        members.sort(key=lambda i: -len(qs[i]["signal_objs"]))
        head = dict(qs[members[0]])
        head["signal_objs"] = [s for i in members for s in qs[i]["signal_objs"]]
        kws = []
        for i in members:
            for k in qs[i].get("keywords", []):
                if k not in kws:
                    kws.append(k)
        head["keywords"] = kws[:8]
        head["change_act"] = next((qs[i].get("change_act") for i in members if qs[i].get("change_act")), None)
        out.append(head)
    return out


def related_acts(search: str, keywords: list[str], limit: int = 5) -> list[dict]:
    """Acts found by our search (step 04) for the Armenian keywords.

    The combined query and each keyword are searched; an act counts when it is the best hit of the
    combined query or is found by at least two queries (a single stray hit is noise). Armenian
    originals in force only: translations are separate documents of the same act."""
    found: dict[int, dict] = {}
    queries = [" ".join(keywords[:3])] + keywords[:5]
    for qi, q in enumerate(queries):
        if not q.strip():
            continue
        url = f"{search}/api/search?" + urllib.parse.urlencode({"q": q, "mode": "auto", "lang": "hy"})
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = json.load(r)
        except Exception:
            continue
        for rank, g in enumerate(data.get("groups", [])[:5]):
            act = g["act"]
            if act.get("status") not in (None, "active") or act.get("lang", "hy") != "hy":
                continue
            e = found.setdefault(act["arlis_id"], {"arlis_id": act["arlis_id"], "title": act["title"],
                                                    "number": act.get("number"), "weight": 0.0, "hits": 0,
                                                    "top": False})
            e["weight"] += (1.5 if qi == 0 else 1.0) / (rank + 1)
            e["hits"] += 1
            e["top"] = e["top"] or (qi == 0 and rank == 0)
    kept = [e for e in found.values() if e["top"] or e["hits"] >= 2]
    ranked = sorted(kept, key=lambda e: -e["weight"])[:limit]
    return [{"arlis_id": e["arlis_id"], "title": e["title"], "number": e["number"],
             "weight": round(e["weight"], 2)} for e in ranked]


def host(url: str) -> str:
    return urllib.parse.urlsplit(url).netloc.removeprefix("www.")


def independent(signals: list[dict]) -> int:
    """Distinct evidence: each web page counts once; suggestions count once per distinct wording."""
    keys = set()
    for s in signals:
        if s["type"] == "search_suggest":
            keys.add(("suggest", norm(s["question"])))
        else:
            keys.add((s["type"], s["source"]))
    return len(keys)


def score(q: dict, recent_acts: dict[int, str], today: date) -> int:
    sig = q["signal_objs"]
    n = independent(sig)
    s = 55 * (1 - math.exp(-n / 3.5))  # saturates: 1 -> 13, 3 -> 32, 6 -> 45, 10 -> 52
    langs = {x["lang"] for x in sig}
    types = {x["type"] for x in sig}
    s += 6 * (len(langs) - 1)  # asked in several languages
    s += 5 * (len(types - {"law_change"}) - 1 if len(types - {"law_change"}) > 1 else 0)
    if "gov_faq" in types:
        s += 8  # an authority answers it as a frequent question
    # freshness of the evidence (suggestions are as of the collection date)
    dates = [x.get("date") for x in sig if x.get("date")]
    if dates:
        age = (today - date.fromisoformat(max(dates)[:10])).days
        s += 6 if age <= 90 else 3 if age <= 365 else 0
    # link with recent amendments: the question was made from an amendment of our base (full
    # bonus), or the main related act was amended in the window (small bonus: big codes change
    # often, so this says little about the question itself)
    if q.get("change_act"):
        s += 12
        q["recent_change"] = {"act_id": q["change_act"], "date": recent_acts.get(q["change_act"]), "kind": "source"}
    elif q["related_acts"] and q["related_acts"][0]["arlis_id"] in recent_acts:
        top = q["related_acts"][0]["arlis_id"]
        s += 3
        q["recent_change"] = {"act_id": top, "date": recent_acts.get(top), "kind": "related"}
    return max(1, min(100, round(s)))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--search", default="http://localhost:3123")
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()

    raw = json.loads((FAQ / "raw_signals.json").read_text("utf-8"))["signals"]
    by_topic: dict[str, list[dict]] = defaultdict(list)
    seen = set()
    for s in raw:
        if s["type"] == "law_change":
            continue  # handled from changes.json with article titles
        k = (norm(s["question"]), s["topic_hint"])
        if k in seen and s["type"] == "search_suggest":
            # the same suggestion reached from several seeds: keep every source, cluster once
            for x in by_topic[s["topic_hint"]]:
                if norm(x["question"]) == k[0]:
                    x.setdefault("also", []).append(s)
                    break
            continue
        seen.add(k)
        by_topic[s["topic_hint"] or "other"].append(s)

    print(f"{sum(map(len, by_topic.values()))} distinct signals in {len(by_topic)} topics", flush=True)
    with ThreadPoolExecutor(args.workers) as ex:
        results = list(ex.map(lambda t: cluster_topic(t, by_topic[t]), list(by_topic)))
    qs = [q for r in results for q in r]
    for q in qs:  # bring back the duplicate sources of a suggestion
        q["signal_objs"] = [y for s in q["signal_objs"] for y in [s, *s.get("also", [])]]

    changes = json.loads((REPO / "public" / "data" / "changes.json").read_text("utf-8"))
    qs += change_questions(changes)

    grouped: dict[str, list[dict]] = defaultdict(list)
    for q in qs:
        grouped[q["topic"]].append(q)
    with ThreadPoolExecutor(args.workers) as ex:
        merged = list(ex.map(lambda t: merge_duplicates(t, grouped[t]), list(grouped)))
    qs = [q for r in merged for q in r]
    print(f"{len(qs)} questions after merging", flush=True)

    with ThreadPoolExecutor(4) as ex:
        rel = list(ex.map(lambda q: related_acts(args.search, q.get("keywords", [])), qs))
    for q, r in zip(qs, rel):
        q["related_acts"] = r

    recent_acts: dict[int, str] = {}
    cutoff = f"{date.today().year - 1}-{date.today():%m-%d}"
    for it in changes.get("items", []):
        if it["date"] >= cutoff:
            recent_acts[it["act_id"]] = max(recent_acts.get(it["act_id"], ""), it["date"])
    today = date.today()
    out = []
    for q in qs:
        if FOREIGN_LAW.search(q["en"]):
            continue  # a question about another country's law (the model kept it by mistake)
        sc = score(q, recent_acts, today)
        srcs = []
        for s in q["signal_objs"]:
            e = {"url": s["source"], "type": s["type"], "lang": s["lang"], "text": s["question"]}
            if e not in srcs:
                srcs.append(e)
        out.append({
            "question": {"hy": q["hy"].strip(), "ru": q["ru"].strip(), "en": q["en"].strip()},
            "topic": q["topic"],
            "score": sc,
            "signals_count": independent(q["signal_objs"]),
            "sources": srcs[:12],
            "related_acts": q["related_acts"],
            "keywords": q.get("keywords", []),
            "recent_change": q.get("recent_change"),
        })
    out.sort(key=lambda q: (-q["score"], -q["signals_count"], q["question"]["ru"]))
    used: set[str] = set()
    for q in out:  # stable, readable id from the English wording (used in URLs and answers)
        base = "-".join(re.findall(r"[a-z0-9]+", q["question"]["en"].lower()))[:60].strip("-") or "q"
        qid, n = base, 2
        while qid in used:
            qid, n = f"{base}-{n}", n + 1
        used.add(qid)
        q["id"] = qid
    out = [{"id": q.pop("id"), **q} for q in out]
    (FAQ / "questions.json").write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "generated_by": llm.MODEL,
        "method": "scripts/faq/build_questions.py",
        "count": len(out),
        "questions": out,
    }, ensure_ascii=False, indent=1), "utf-8")
    counts = defaultdict(int)
    for q in out:
        counts[q["topic"]] += 1
    print(f"{len(out)} questions -> faq/questions.json; by topic: {dict(counts)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
