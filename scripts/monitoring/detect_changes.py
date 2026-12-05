"""Changes between two snapshots of the base (step 14.2).

    NVIDIA_API_KEY=... LLM_MODEL=... python3 -m scripts.monitoring.detect_changes \\
        data/monitoring/snapshots/2026-06-01.json data/monitoring/snapshots/2026-12-03.json \\
        [--no-ai] [--workers 3]

Found:
  - new acts of the working set, acts that lost force;
  - new editions of an act, with the articles amended, added and repealed (texts compared after
    normalising spaces, quotes and apostrophes, so a reformatted source is not a change);
  - provisions that come into force (or stop) on a later day, from the article notes;
  - new decisions of the Court of Cassation and the Constitutional Court.
Every change is bound to spheres (lib/monitoring/topics.json: a whole act, or the articles of a
chapter) and to its acts and articles, for subscriptions to a norm.

A new edition gets a short description in three languages written by the model: what changed and
for whom it matters, 2-3 sentences, with the norm as [[act_id:artN]]. It is checked as the AI
lawyer's answers are (step 06): every norm marker is an article of this change that exists, every
number of the description is in the texts the model was given, each language is the right one.
A description that fails twice is replaced by a plain one built without the model. Court
decisions are described by their topic (step 09), coming provisions by their date: no model.

Writes data/changes/{new date}.json and public/data/monitoring/changes.json (the newest run, read
by /changes, the home page and the Telegram bot).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from scripts.build_changes import LATER, LONG_DATE, MONTHS, PAIR, UNTIL
from scripts.common.lang import wrong_fields
from scripts.faq.verify import normalize

REPO = Path(__file__).resolve().parents[2]
TOPICS = REPO / "lib" / "monitoring" / "topics.json"
OUT_DIR = REPO / "data" / "changes"
PUBLIC = REPO / "public" / "data" / "monitoring" / "changes.json"
ACTS = REPO / "public" / "data" / "acts"

MAX_ARTICLES_TO_MODEL = 6
MAX_TEXT = 1500
MARKER = re.compile(r"\[\[(\d+):art([\w.\-]+)\]\]")
NUM = re.compile(r"\d+(?:[.,]\d+)*")

# --- spheres ---------------------------------------------------------------------------------


class Spheres:
    def __init__(self, path: Path = TOPICS):
        data = json.loads(path.read_text("utf-8")) if path.exists() else {"spheres": []}
        self.whole: dict[int, set[str]] = {}
        self.part: dict[int, dict[str, set[str]]] = {}
        for s in data["spheres"]:
            for a in s["acts"]:
                if a["articles"] is None:
                    self.whole.setdefault(a["base_id"], set()).add(s["id"])
                else:
                    for n in a["articles"]:
                        self.part.setdefault(a["base_id"], {}).setdefault(n, set()).add(s["id"])

    def of(self, base_id: int, articles: list[str] | None = None) -> list[str]:
        out = set(self.whole.get(base_id, set()))
        part = self.part.get(base_id, {})
        for n in articles if articles is not None else list(part):
            out |= part.get(n, set())
        return sorted(out)


# --- comparing ---------------------------------------------------------------------------------


def same_text(a: str, b: str) -> bool:
    """Equal up to spaces, kinds of quotes and apostrophes: a reformatted source ("word :" in one
    load, "word:" in another) is not an amendment."""
    return re.sub(r"\s+", "", normalize(a)) == re.sub(r"\s+", "", normalize(b))


def repealed(art: dict | None) -> bool:
    return bool(art) and (art.get("status") == "repealed" or not art.get("text", "").strip())


def coming(rec: dict, after: str) -> set[tuple[str, str, str, str | None]]:
    """(kind, day, article, changing act) of provisions that start or stop after `after`."""
    out = set()
    for num, art in rec["articles"].items():
        for raw in art.get("notes") or []:
            note = raw.replace("․", ".")
            later, until = LATER.search(note), UNTIL.search(note)
            m = LONG_DATE.search(note)
            if not (later or until) or not m:
                continue
            day = f"{m[1]}-{MONTHS[m[2]]}-{int(m[3]):02d}"
            if day > after:
                act = PAIR.search(note)
                out.add(("lost_force" if until else "in_force", day, num, act[1] if act else None))
    return out


def article_order(n: str):
    parts = re.findall(r"\d+", n)
    return [int(p) for p in parts] or [0]


def detect(old: dict, new: dict, spheres: Spheres) -> list[dict]:
    items = []
    today = new["date"]
    for key, rec in new["acts"].items():
        base = rec["base_id"]
        ref = {"base_id": base, "act_id": rec["act_id"], "title": rec["title"], "number": rec.get("number"),
               "type": rec.get("type")}
        prev = old["acts"].get(key)
        if prev is None:
            items.append({**ref, "id": f"act:{base}", "kind": "new_act", "date": (rec.get("dates") or {}).get("adopted") or today,
                          "articles": [], "spheres": spheres.of(base)})
            continue
        if prev.get("status") != "lost_force" and rec.get("status") == "lost_force":
            items.append({**ref, "id": f"lost:{base}", "kind": "lost_force",
                          "date": (rec.get("dates") or {}).get("lost_force") or today, "articles": [], "spheres": spheres.of(base)})
        # Changing acts adopted since the previous snapshot; the edition text changes when the
        # consolidated edition in force is another one (one adopted now may apply later).
        known = {e.get("changing_act_id") or e["date"] for e in prev["editions"]}
        new_eds = [e for e in rec["editions"] if (e.get("changing_act_id") or e["date"]) not in known]
        if rec["act_id"] != prev["act_id"]:
            arts = []
            if rec["texts"] and prev["texts"]:
                for num in sorted(set(rec["articles"]) | set(prev["articles"]), key=article_order):
                    a, b = prev["articles"].get(num), rec["articles"].get(num)
                    if b is None or (repealed(b) and not repealed(a)):
                        if a and not repealed(a):
                            arts.append({"number": num, "change": "repealed", "title": a["title"]})
                    elif a is None or repealed(a):
                        if not repealed(b):
                            arts.append({"number": num, "change": "added", "title": b["title"]})
                    elif not same_text(a["text"], b["text"]):
                        arts.append({"number": num, "change": "amended", "title": b["title"]})
            items.append({
                **ref, "id": f"edition:{rec['act_id']}", "kind": "amended",
                "date": (rec.get("edition_valid") or {}).get("from") or max((e["date"] for e in new_eds), default=today),
                "from_act_id": prev["act_id"],
                "changing_acts": [e["changing_act"] for e in new_eds if e.get("changing_act")],
                "articles": arts, "texts_compared": bool(rec["texts"] and prev["texts"]),
                "spheres": spheres.of(base, [a["number"] for a in arts]) if arts else spheres.of(base),
            })
        # One item per article and day: an article can carry two notes of the same date (two
        # changing acts, or the note repeated for two parts).
        soon: dict[tuple[str, str, str], list[str]] = {}
        for kind, day, num, chg in sorted(coming(rec, today) - coming(prev, today), key=lambda x: (x[:3], x[3] or "")):
            acts = soon.setdefault((kind, day, num), [])
            if chg and chg not in acts:
                acts.append(chg)
        for (kind, day, num), chg in soon.items():
            art = rec["articles"].get(num) or {}
            items.append({**ref, "id": f"{kind}:{rec['act_id']}:{num}:{day}", "kind": "in_force_soon" if kind == "in_force" else "stops_soon",
                          "date": day, "articles": [{"number": num, "change": kind, "title": art.get("title", "")}],
                          "changing_acts": chg, "spheres": spheres.of(base, [num])})

    act_base = {}
    for p in ACTS.glob("*.json"):
        d = json.loads(p.read_text("utf-8"))
        act_base[d["arlis_id"]] = d.get("base_id") or d["arlis_id"]
    for did, d in new["decisions"].items():
        if did in old["decisions"]:
            continue
        cited: dict[int, list[str]] = {}
        for addr in d.get("addresses") or []:
            m = re.match(r"(\d+)(?::art([\w.\-]+))?", addr)
            if m and int(m[1]) in act_base:
                cited.setdefault(act_base[int(m[1])], []).append(m[2]) if m[2] else cited.setdefault(act_base[int(m[1])], [])
        sph = sorted({s for b, arts in cited.items() for s in spheres.of(b, [a for a in arts if a])})
        items.append({
            "id": f"decision:{did}", "kind": "decision", "date": d["date"], "decision_id": did,
            "court": d["court"], "chamber": d.get("chamber"), "case_number": d.get("case_number"),
            "positions": d.get("positions") or 0,
            "cited": [{"base_id": b, "articles": sorted(set(a for a in arts if a), key=article_order)} for b, arts in cited.items()],
            "summary": {"hy": d.get("topic_hy"), "ru": d.get("topic_ru"), "en": d.get("topic_en")},
            "summary_ai": False, "spheres": sph,
        })
    # The edition comparison of the site has the acts whose editions are stored (step 08).
    eidx_path = REPO / "public" / "data" / "editions" / "index.json"
    eidx = json.loads(eidx_path.read_text("utf-8")) if eidx_path.exists() else {}
    for it in items:
        if it["kind"] == "amended":
            it["compare"] = eidx.get(str(it.get("from_act_id"))) == it["act_id"]
        it["importance"] = importance(it)
        it["urgent"] = it["kind"] in ("in_force_soon", "stops_soon") and it["date"] <= (date.fromisoformat(today) + timedelta(days=1)).isoformat()
    items.sort(key=lambda x: (-x["importance"], x["date"]), reverse=False)
    return items


def importance(it: dict) -> int:
    """For the order of a digest and the choice of the channel's posts."""
    score = {"new_act": 6, "lost_force": 5, "amended": 4, "in_force_soon": 4, "stops_soon": 3, "decision": 2}[it["kind"]]
    if it.get("type") in ("code", "constitution"):
        score += 3
    score += min(len(it.get("articles") or []), 10) // 3
    if it["kind"] == "decision":
        score += 3 if it.get("positions") else 0
        score += 2 if it.get("court") == "constitutional" else 0
    return score


# --- descriptions ----------------------------------------------------------------------------

SYSTEM = """You write short notes for a legal monitoring service about a change of Armenian legislation, for lawyers, accountants and businesses.

You get an act, the acts that changed it and, for the most important articles, the old and the new text. Reply with JSON only:
{{"hy": "...", "ru": "...", "en": "..."}}

Each note: 2-3 sentences in its own language (Armenian, Russian, English): what changed and for whom it matters. Plain words, no introductions.
- Mark the main changed article as [[{act_id}:artN]] (N the article number), at least once in each note; only articles from the list.
- Say only what the texts show. Every number, amount, date and term you write must be in the texts given. If the texts do not show what changed in substance, say which articles changed.
- "ru" is in Russian and "en" in English even though the texts are Armenian; no Armenian quotes."""


def model_input(it: dict, old: dict, new: dict) -> tuple[str, str]:
    prev, rec = old["acts"][str(it["base_id"])], new["acts"][str(it["base_id"])]
    lines = [f"Act: {it['title']} ({it.get('number') or ''}), act_id {it['act_id']}",
             f"Changed by: {', '.join(it.get('changing_acts') or []) or '—'}",
             f"Articles changed ({len(it['articles'])}): " + ", ".join(f"{a['number']} ({a['change']})" for a in it["articles"][:60])]
    texts = [it["title"], " ".join(it.get("changing_acts") or [])]
    ranked = sorted(it["articles"], key=lambda a: -abs(len(rec["articles"].get(a["number"], {}).get("text", ""))
                                                        - len(prev["articles"].get(a["number"], {}).get("text", ""))))
    for a in ranked[:MAX_ARTICLES_TO_MODEL]:
        o = prev["articles"].get(a["number"], {}).get("text", "")
        n = rec["articles"].get(a["number"], {}).get("text", "")
        lines.append(f"\nArticle {a['number']} «{a['title']}» — {a['change']}")
        lines.append(f"OLD: {o[:MAX_TEXT] or '—'}")
        lines.append(f"NEW: {n[:MAX_TEXT] or '—'}")
        texts += [o[:MAX_TEXT], n[:MAX_TEXT], a["number"]]
    return "\n".join(lines), "\n".join(texts)


def problems(summary: dict, it: dict, given: str) -> list[str]:
    out = []
    changed = {a["number"] for a in it["articles"]}
    pool = set(NUM.findall(given)) | {str(it["act_id"])} | set(re.findall(r"\d+", it.get("date", "")))
    for lang in ("hy", "ru", "en"):
        s = summary.get(lang)
        if not isinstance(s, str) or not s.strip():
            out.append(f"{lang}: empty")
            continue
        marks = MARKER.findall(s)
        if not marks:
            out.append(f"{lang}: no [[{it['act_id']}:artN]] marker")
        for aid, art in marks:
            if int(aid) != it["act_id"] or art not in changed:
                out.append(f"{lang}: marker [[{aid}:art{art}]] is not an article of this change")
        for n in NUM.findall(MARKER.sub(" ", s)):
            if n not in pool and n.replace(",", ".") not in pool:
                out.append(f"{lang}: number {n} is not in the texts")
    out += [f"{f}: wrong language" for f in wrong_fields({"s": summary}, ["s"])]
    return out


def plain(it: dict) -> dict:
    """The description without the model: which articles changed."""
    arts = [a["number"] for a in it["articles"]]
    by = ", ".join(it.get("changing_acts") or [])
    if not arts:
        return {"hy": f"Ակտը փոփոխվել է{(' ' + by + ' ակտով') if by else ''}։",
                "ru": f"В акт внесены изменения{(' (' + by + ')') if by else ''}.",
                "en": f"The act was amended{(' (' + by + ')') if by else ''}."}
    lst = ", ".join(arts[:12]) + ("…" if len(arts) > 12 else "")
    return {"hy": f"Փոփոխվել են հոդվածներ՝ {lst}{(' (' + by + ')') if by else ''}։",
            "ru": f"Изменены статьи {lst}{(' (' + by + ')') if by else ''}.",
            "en": f"Articles {lst} were amended{(' (' + by + ')') if by else ''}."}


def describe(it: dict, old: dict, new: dict) -> None:
    from scripts import llm
    if it["kind"] != "amended" or not it["articles"]:
        it.update(summary=plain(it), summary_ai=False) if it["kind"] == "amended" else None
        return
    user, given = model_input(it, old, new)
    system = SYSTEM.format(act_id=it["act_id"])
    last = []
    for attempt in range(2):
        prompt = user if not last else user + "\n\nYour previous note had these problems, avoid them:\n- " + "\n- ".join(last[:8])
        res = llm.chat_json(system, prompt, max_tokens=8000, temperature=0.2 + 0.3 * attempt)
        res = res if isinstance(res, dict) else {}
        summary = {k: (res.get(k) or "").strip() for k in ("hy", "ru", "en")}
        last = problems(summary, it, given)
        if not last:
            it.update(summary=summary, summary_ai=True, summary_model=llm.MODEL)
            return
    it.update(summary=plain(it), summary_ai=False, summary_rejected=last[:8])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("old")
    ap.add_argument("new")
    ap.add_argument("--no-ai", action="store_true")
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()
    old = json.loads(Path(args.old).read_text("utf-8"))
    new = json.loads(Path(args.new).read_text("utf-8"))
    items = detect(old, new, Spheres())
    if args.no_ai:
        for it in items:
            if it["kind"] == "amended":
                it.update(summary=plain(it), summary_ai=False)
    else:
        with ThreadPoolExecutor(args.workers) as ex:
            list(ex.map(lambda it: describe(it, old, new), items))
    for it in items:
        if it["kind"] in ("in_force_soon", "stops_soon"):
            n = it["articles"][0]["number"]
            d = it["date"]
            it["summary"] = {
                "hy": f"Հոդված {n}-ը {'ուժի մեջ է մտնում' if it['kind'] == 'in_force_soon' else 'գործում է մինչև'} {d}։",
                "ru": f"Статья {n} {'вступает в силу' if it['kind'] == 'in_force_soon' else 'действует до'} {d}.",
                "en": f"Article {n} {'comes into force on' if it['kind'] == 'in_force_soon' else 'applies until'} {d}."}
            it["summary_ai"] = False
        elif it["kind"] in ("new_act", "lost_force"):
            it.setdefault("summary", None)
            it["summary_ai"] = False
    run = {"from": old["date"], "to": new["date"], "items": items}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / f"{new['date']}.json").write_text(json.dumps(run, ensure_ascii=False, indent=1) + "\n", "utf-8")
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.write_text(json.dumps(run, ensure_ascii=False) + "\n", "utf-8")
    from collections import Counter
    print(f"{old['date']} -> {new['date']}: {len(items)} changes {dict(Counter(i['kind'] for i in items))}; "
          f"AI descriptions {sum(1 for i in items if i.get('summary_ai') and i['kind'] == 'amended')}, "
          f"plain {sum(1 for i in items if i['kind'] == 'amended' and not i.get('summary_ai'))}; "
          f"without sphere {sum(1 for i in items if not i['spheres'])}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
