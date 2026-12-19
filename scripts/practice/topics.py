"""One-line topics of court decisions in three languages (fix-review-01, B5).

For every decision of the Court of Cassation and the Constitutional Court:
  - AI: the legal issue in one line (up to 100 characters) in Armenian, Russian and English, from
    the court's reasoning and the operative part; shown with the mark "topic determined
    automatically". Ten decisions per request; results cached in
    data/processed/practice/topics.json, so a rerun only asks for what is missing.
  - Without text, or when the model gives nothing usable: the first applied norm,
    "ст. 353 УПК РА — Право на обжалование" (the article's title from our base where we have it).
Names of people are never put in a topic (CLAUDE.md, personal data).

Usage: LLM_MODEL=... python3 -m scripts.practice.topics [--limit N] [--workers 3] [--no-ai]
Then: python3 -m scripts.practice.build_public
"""
from __future__ import annotations

import argparse
import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from scripts import llm

REPO = Path(__file__).resolve().parents[2]
PRACTICE = REPO / "data" / "processed" / "practice"
CACHE = PRACTICE / "topics.json"
PUB = REPO / "public" / "data"
MAX_LEN = 100
BATCH = 10

SYSTEM = """You write one-line topics for decisions of the courts of the Republic of Armenia.
For each decision give the legal issue it resolves, as a short headline of at most 90 characters,
in three languages: Armenian ("hy"), Russian ("ru") and English ("en"). The same meaning in all three.
Rules:
- The issue of law, not the parties: never write names of people or companies.
- No case numbers, no dates, no court names, no "Decision on". A noun phrase, like
  "Restoration of the deadline for appeal in an administrative case" / "Восстановление срока на обжалование".
- Base it on the reasoning and the operative part given; if the text is unreadable, use the norms listed.
- Normal sentence case, no quotes around the topic, no full stop at the end.
Reply with JSON only: {"items": [{"id": "...", "hy": "...", "ru": "...", "en": "..."}]}"""

ABBR_RU = {
    "ՔԱՂԱՔԱՑԻԱԿԱՆ ՕՐԵՆՍԳԻՐՔ": "ГК РА", "ՔՐԵԱԿԱՆ ՕՐԵՆՍԳԻՐՔ": "УК РА",
    "ՔՐԵԱԿԱՆ ԴԱՏԱՎԱՐՈՒԹՅԱՆ ՕՐԵՆՍԳԻՐՔ": "УПК РА", "ՔԱՂԱՔԱՑԻԱԿԱՆ ԴԱՏԱՎԱՐՈՒԹՅԱՆ ՕՐԵՆՍԳԻՐՔ": "ГПК РА",
    "ՎԱՐՉԱԿԱՆ ԴԱՏԱՎԱՐՈՒԹՅԱՆ ՕՐԵՆՍԳԻՐՔ": "АПК РА", "ԱՇԽԱՏԱՆՔԱՅԻՆ ՕՐԵՆՍԳԻՐՔ": "ТК РА",
    "ՀԱՐԿԱՅԻՆ ՕՐԵՆՍԳԻՐՔ": "НК РА", "ԸՆՏԱՆԵԿԱՆ ՕՐԵՆՍԳԻՐՔ": "СК РА", "ՀՈՂԱՅԻՆ ՕՐԵՆՍԳԻՐՔ": "ЗК РА",
    "ՍԱՀՄԱՆԱԴՐՈՒԹՅՈՒՆ": "Конституция РА",
}
ABBR_EN = {
    "ГК РА": "Civil Code", "УК РА": "Criminal Code", "УПК РА": "Criminal Procedure Code",
    "ГПК РА": "Civil Procedure Code", "АПК РА": "Administrative Procedure Code", "ТК РА": "Labour Code",
    "НК РА": "Tax Code", "СК РА": "Family Code", "ЗК РА": "Land Code", "Конституция РА": "Constitution",
}


def excerpt(d: dict) -> str:
    """Reasoning and operative part, about 2 500 characters."""
    t = "\n".join(d.get("paragraphs") or [])
    t = re.sub(r"[․.\s]{8,}", " ", t)  # dotted leaders of the PDF
    if len(t) < 200:
        return ""
    head = ""
    m = re.search(r"պատճառաբանություն|Վճռաբեկ բողոքի հիմքերը|քննության առարկան", t)
    if m:
        head = t[m.start(): m.start() + 1600]
    else:
        head = t[600:2200]
    m = None
    for m in re.finditer(r"Ո\s?Ր\s?Ո\s?Շ\s?Ե\s?Ց|ՈՐՈՇԵՑ|ՈՐՈՇՈՒՄ\s+Է|Որոշեց", t):
        pass
    tail = t[m.start(): m.start() + 900] if m else t[-900:]
    return f"{head}\n…\n{tail}"


class Norms:
    """Short names of acts and titles of articles from our base, for the fallback topic."""

    def __init__(self):
        self.titles = json.loads((PUB / "titles.json").read_text("utf-8")).get("titles", {}) if (PUB / "titles.json").exists() else {}
        self.art: dict[tuple[int, str, str], str] = {}
        # base act id -> title, also for acts outside the working set (old codes)
        pa = PUB / "practice" / "acts.json"
        self.bases = {int(k): v for k, v in json.loads(pa.read_text("utf-8")).items()} if pa.exists() else {}

    def article_title(self, act: int, art: str, lang: str) -> str | None:
        key = (act, art, lang)
        if key in self.art:
            return self.art[key]
        title = None
        p = PUB / "acts" / f"{act}.json" if lang == "hy" else PUB / "translations" / f"{act}.{lang}.json"
        if p.exists():
            d = json.loads(p.read_text("utf-8"))
            stack = list(d.get("structure") or [])
            while stack:
                n = stack.pop()
                if n.get("kind") == "article" and n.get("number") == art:
                    title = n.get("title")
                    break
                stack.extend(n.get("children") or [])
        self.art[key] = title
        return title

    def label(self, n: dict, subject: str | None) -> dict | None:
        art = n.get("article")
        if not art:
            return None
        hy_act = (self.titles.get(str(n.get("act_id"))) or {}).get("hy") or \
            (self.bases.get(n.get("base") or 0) or {}).get("title") or ""
        up = re.sub(r"\s*\(.*\)$", "", re.sub(r"^ՀՀ\s+", "", hy_act.upper()))
        ru_act = next((v for k, v in ABBR_RU.items() if up == k), None)
        out = {}
        for lang in ("hy", "ru", "en"):
            t = self.article_title(n["act_id"], art, lang) if n.get("act_id") else None
            if lang == "hy":
                name = f"{displayCase(hy_act, 'hy')}, հոդված {art}" if hy_act else f"հոդված {art}"
            elif lang == "ru":
                name = f"ст. {art} {ru_act}" if ru_act else f"ст. {art} ({displayCase(hy_act, 'hy')})" if hy_act else f"ст. {art}"
            else:
                name = (f"Article {art}, {ABBR_EN[ru_act]}" if ru_act
                        else f"Article {art} ({displayCase(hy_act, 'hy')})" if hy_act else f"Article {art}")
            out[lang] = f"{name} — {t}" if t else name
        if subject and "." in subject and not self.article_title(n.get("act_id") or 0, art, "hy"):
            out["hy"] = subject  # "ՀՀ Քրեական դատավարության օրենսգիրք, Հոդված 353. …" from the court's card
        return {k: v[:MAX_LEN] for k, v in out.items()}


def displayCase(title: str, lang: str) -> str:
    """Normal case for a title in capitals (as components/titles.ts displayCase, simplified)."""
    letters = [c for c in title if c.isalpha()]
    if not letters or any(c.islower() for c in letters):
        return title
    words = title.split()
    out = [w if w in ("ՀՀ", "РА") else w.lower() for w in words]
    if out and out[0] not in ("ՀՀ", "РА"):
        out[0] = out[0][:1].upper() + out[0][1:]
    return " ".join(out)


SCRIPT = {"hy": r"[\u0531-\u0587]", "ru": r"[А-яЁё]", "en": r"[A-Za-z]"}
# letters a topic may contain: its own script, Latin for abbreviations, digits and punctuation
FOREIGN = re.compile(r"[\u0590-\u08FF\u0E00-\u0EFF\u3000-\u9FFF\uAC00-\uD7AF]")


def clean(s: str) -> str:
    s = re.sub(r"\s+", " ", str(s or "")).strip().strip("«»\"'").rstrip(".։")
    if len(s) > MAX_LEN:  # cut at a word, never in the middle of one
        s = s[: MAX_LEN - 1].rsplit(" ", 1)[0].rstrip(",;:—- ") + "…"
    return s


def valid(lang: str, s: str) -> bool:
    """A topic in its language's script, without stray letters of other scripts (Arabic, CJK)."""
    letters = [c for c in s if c.isalpha()]
    own = sum(1 for c in letters if re.match(SCRIPT[lang], c))
    return bool(s) and len(s) >= 12 and not FOREIGN.search(s) and own >= 0.7 * max(1, len(letters))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--no-ai", action="store_true")
    args = ap.parse_args()
    cache = json.loads(CACHE.read_text("utf-8")) if CACHE.exists() else {}
    docs = []
    for sub in ("cassation", "concourt"):
        for p in sorted((PRACTICE / sub).glob("*.json")):
            d = json.loads(p.read_text("utf-8"))
            prefix = "cass" if sub == "cassation" else "cc"
            docs.append((f"{prefix}-{d['id']}" if not str(d["id"]).startswith(prefix) else str(d["id"]), d))
    # drop AI topics that fail the check (made before it existed)
    for i, v in list(cache.items()):
        if v.get("source") == "ai" and not all(valid(k, v.get(k, "")) for k in ("hy", "ru", "en")):
            del cache[i]
    todo = [(i, d) for i, d in docs if cache.get(i, {}).get("source") != "ai"]
    if args.limit:
        todo = todo[: args.limit]
    norms = Norms()
    lock = threading.Lock()
    print(f"decisions {len(docs)}, without an AI topic {len(todo)}", flush=True)

    def fallback(i: str, d: dict):
        first = next(iter(sorted(d.get("norms") or [], key=lambda n: (-n.get("tagged", False), -n.get("count", 0)))), None)
        subject = None
        for t in d.get("tagged") or []:
            if isinstance(t, dict) and t.get("act"):
                subject = f"{t['act']}, {t.get('article') or ''}".strip(", ")
                break
        lab = norms.label(first, subject) if first else None
        if lab:
            cache[i] = {**lab, "source": "norm"}

    def batch(chunk):
        items = [(i, d, excerpt(d)) for i, d in chunk]
        ask = [(i, d, x) for i, d, x in items if x]
        got = {}
        if ask and not args.no_ai:
            user = "\n\n".join(
                f'<decision id="{i}">\nNorms: {", ".join(n.get("address") or n.get("article") for n in (d.get("norms") or [])[:6])}\n{x}\n</decision>'
                for i, d, x in ask)
            for _ in range(2):
                res = llm.chat_json(SYSTEM, user, max_tokens=8000, effort="low")  # 3000 ran out in reasoning: empty replies
                rows = res.get("items") if isinstance(res, dict) else None
                if isinstance(rows, list):
                    got = {str(r.get("id")): r for r in rows if isinstance(r, dict)}
                    if all(i in got for i, _, _ in ask):
                        break
        with lock:
            for i, d, _ in items:
                r = got.get(i)
                c = {k: clean(r.get(k)) for k in ("hy", "ru", "en")} if r else {}
                if c and all(valid(k, c[k]) for k in ("hy", "ru", "en")):
                    cache[i] = c | {"source": "ai", "model": llm.MODEL}
                elif cache.get(i, {}).get("source") != "ai":
                    fallback(i, d)
            CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=0), "utf-8")

    chunks = [todo[k: k + BATCH] for k in range(0, len(todo), BATCH)]
    with ThreadPoolExecutor(args.workers) as ex:
        for n, _ in enumerate(ex.map(batch, chunks), 1):
            if n % 10 == 0 or n == len(chunks):
                print(f"[{n}/{len(chunks)}] ai {sum(v.get('source') == 'ai' for v in cache.values())}, "
                      f"norm {sum(v.get('source') == 'norm' for v in cache.values())}", flush=True)
    for i, d in docs:
        if i not in cache:
            fallback(i, d)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=0), "utf-8")
    none = sum(1 for i, _ in docs if i not in cache)
    print(f"done: ai {sum(v.get('source') == 'ai' for v in cache.values())}, "
          f"norm {sum(v.get('source') == 'norm' for v in cache.values())}, none {none}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
