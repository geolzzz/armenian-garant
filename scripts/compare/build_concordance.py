"""RA <-> RF concordance (step 16.2): for an Armenian article, 0-3 Russian articles on the same
matter, for comparison only.

For the most cited articles of the Labour, Civil and Tax codes and the laws on LLCs and on state
registration of legal entities of Armenia (court practice, editorial
answers): candidates from the Russian acts by a word search over article titles and openings
(the query is the official Russian translation of the Armenian article, else its Armenian title),
then the model reads the Armenian text and the candidates and says which correspond, fully or in
part, with a note for the editor. A partial match of low confidence goes to the lawyer's review
queue (/admin/review, "Соответствия РФ"). Writes data/processed/concordance/{arlis_id}.json and
the working set for the site: public/data/rf/concordance.json and public/data/rf/articles.json
(only the Russian articles that the map uses, with source and date).

    NVIDIA_API_KEY=... LLM_MODEL=... python3 -m scripts.compare.build_concordance [--top 100] [--workers 3]
"""

from __future__ import annotations

import argparse
import collections
import glob
import json
import math
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from scripts import llm
from scripts.rf.parse_ips import articles as rf_articles

REPO = Path(__file__).resolve().parents[2]
RF = REPO / "data" / "processed" / "rf" / "acts"
OUT = REPO / "data" / "processed" / "concordance"
PUBLIC = REPO / "public" / "data" / "rf"
ACTS = REPO / "public" / "data" / "acts"
# Armenian code (base id) -> current edition, its Russian translation, Russian acts to search
CODES = {
    51: {"name": "Labour Code", "rf": ["tk"]},
    29: {"name": "Civil Code", "rf": ["gk1", "gk2", "gk3", "gk4", "ooo", "zhk"]},
    109017: {"name": "Tax Code", "rf": ["nk1", "nk2"]},
    991: {"name": "Law on Limited Liability Companies", "rf": ["ooo"]},
    863: {"name": "Law on State Registration of Legal Entities", "rf": ["reg"]},
}
CANDIDATES = 12
CANDIDATES_WIDE = 24  # second pass over rows without a match
REVIEW_BELOW = 0.7

SYSTEM = """You compare an article of an Armenian code with Russian federal law for lawyers who know Russian law and work in Armenia. Russian law is for comparison only.

You get the Armenian article (Armenian text, and a Russian translation if there is one, which may be of an older edition) and candidate Russian articles with their addresses. Reply with JSON only:
{"matches": [{"rf": "<address from the list>", "match": "full|partial", "confidence": 0.0-1.0, "note": "<one sentence in Russian: what corresponds and what does not>"}], "none": "<if no candidate corresponds: why, one sentence>"}

- "full": the Russian article regulates the same matter in the same scope (the rules themselves may differ: that is what users compare). "partial": it covers part of the matter, or the matter is split over several Russian articles.
- 0 to 3 matches, best first. Only addresses from the list. A candidate that merely shares words is not a match.
- The note says what the articles regulate, not whether the rules are equal; never invent content not in the texts."""

TITLE_SYSTEM = """Translate the titles of articles of an Armenian legal act into Russian legal language, as a Russian lawyer would search for them. Reply with JSON only: {"titles": {"<article number>": "<Russian title>"}}. Keep the numbers exactly as given."""

HINT_SYSTEM = """You know Russian federal law well. For an article of an Armenian act, name the articles of the listed Russian acts that most likely regulate the same matter (the same tax, institution or procedure), best first. Reply with JSON only: {"articles": [{"act": "<act key from the list>", "number": "<article number>"}]}. At most 5; an empty list when Russian law has no counterpart. They are only candidates: their texts are read and judged afterwards."""

STEM = re.compile(r"[а-яё]+")


def words(text: str) -> list[str]:
    return [w[:6] for w in STEM.findall(text.lower()) if len(w) > 3]


def article_text(a: dict, limit: int) -> str:
    out = list(a.get("intro") or [])
    for p in a.get("parts") or []:
        out.append(p.get("text") or "")
        for pt in p.get("points") or []:
            out.append(f"{pt['number']}) {pt.get('text') or ''}")
    return " ".join(out)[:limit]


def top_articles(base: int, n: int) -> list[str]:
    acts = {json.load(open(p))["arlis_id"]: json.load(open(p)) for p in glob.glob(str(ACTS / "*.json"))}
    bases = {a: (d.get("base_id") or a) for a, d in acts.items()}
    cnt = collections.Counter()
    for d in json.loads((REPO / "public" / "data" / "practice" / "index.json").read_text("utf-8")):
        for addr in d.get("addresses") or []:
            m = re.match(r"(\d+):art([\w.]+)", addr)
            if m and bases.get(int(m[1])) == base:
                cnt[m[2]] += 1
    for p in glob.glob(str(REPO / "faq" / "answers" / "*.json")):
        for x in json.load(open(p)).get("norms") or []:
            m = re.match(r"(\d+):art([\w.]+)", (x.get("address") if isinstance(x, dict) else x) or "")
            if m and bases.get(int(m[1])) == base:
                cnt[m[2]] += 3
    return [a for a, _ in cnt.most_common(n)]


class Index:
    """BM25 over the Russian articles: title (weighted) and opening."""

    def __init__(self, keys: list[str]):
        self.docs, self.meta = [], []
        index = {json.load(open(p))["key"]: p for p in glob.glob(str(RF / "*.json"))}
        for k in keys:
            act = json.load(open(index[k]))
            for a in rf_articles(act["structure"]):
                if a.get("status") == "repealed":
                    continue
                self.docs.append(collections.Counter(words(a.get("title") or "") * 3 + words(article_text(a, 600))))
                self.meta.append({"rf": f"rf:{act['rf_id']}:art{a['number']}", "act": act["short_title"], "key": k,
                                  "number": a["number"], "title": a.get("title") or "", "text": article_text(a, 700)})
        self.df = collections.Counter(w for d in self.docs for w in d)
        self.avg = sum(sum(d.values()) for d in self.docs) / max(1, len(self.docs))

    def get(self, key: str, number: str) -> dict | None:
        return next((m for m in self.meta if m["key"] == key and m["number"] == number), None)

    def search(self, query: str, k: int) -> list[dict]:
        q, n, out = set(words(query)), len(self.docs), []
        for i, d in enumerate(self.docs):
            length, s = sum(d.values()), 0.0
            for w in q:
                if w in d:
                    idf = math.log(1 + (n - self.df[w] + 0.5) / (self.df[w] + 0.5))
                    s += idf * d[w] * 2.2 / (d[w] + 1.2 * (0.25 + 0.75 * length / self.avg))
            if s:
                out.append((s, i))
        return [self.meta[i] for _, i in sorted(out, reverse=True)[:k]]


def hinted(base: int, hy_art: dict, ru_art: dict | None, index: "Index") -> list[dict]:
    """Russian articles the model names from its knowledge, looked up in our Russian texts."""
    acts = {m["key"]: m["act"] for m in index.meta}
    user = "\n".join([f"Russian acts: " + "; ".join(f"{k} = {v}" for k, v in acts.items()),
                      f"Armenian {CODES[base]['name']}, article {hy_art['number']} «{hy_art.get('title') or ''}»",
                      article_text(hy_art, 1500)]
                     + ([f"Russian translation: «{ru_art.get('title') or ''}» " + article_text(ru_art, 800)] if ru_art else []))
    res = llm.chat_json(HINT_SYSTEM, user, max_tokens=3000) or {}
    out = []
    for x in res.get("articles") or []:
        if isinstance(x, dict):
            m = index.get(str(x.get("act") or ""), str(x.get("number") or "").strip())
            if m and m not in out:
                out.append(m)
    return out[:5]


def ra_articles(act: dict) -> dict:
    def walk(nodes):
        for n in nodes or []:
            if n["kind"] == "article":
                yield n
            else:
                yield from walk(n.get("children"))
    return {a["number"]: a for a in walk(act.get("structure"))}


def ru_titles(arts: list[dict]) -> dict[str, str]:
    """Search queries for articles missing from the official translation (an inserted article, an
    older translation): the model translates their titles. Used only to find candidates, never shown."""
    out: dict[str, str] = {}
    for i in range(0, len(arts), 40):
        chunk = arts[i:i + 40]
        res = llm.chat_json(TITLE_SYSTEM, "\n".join(f"{a['number']}: {a.get('title') or ''}" for a in chunk),
                            max_tokens=4000) or {}
        for k, v in (res.get("titles") or {}).items():
            if isinstance(v, str) and v.strip():
                out[str(k)] = v.strip()
    return out


def judge(base: int, hy: dict, hy_art: dict, ru_art: dict | None, cands: list[dict], max_tokens: int = 6000) -> dict:
    lines = [f"Armenian {CODES[base]['name']}, article {hy_art['number']} «{hy_art.get('title') or ''}»",
             "Armenian text: " + article_text(hy_art, 3000)]
    if ru_art:
        lines.append(f"Russian translation (official, may be older): «{ru_art.get('title') or ''}» " + article_text(ru_art, 1500))
    lines.append("\nCandidates:")
    for c in cands:
        lines.append(f"- {c['rf']} — {c['act']}, статья {c['number']} «{c['title']}»: {c['text']}")
    res = llm.chat_json(SYSTEM, "\n".join(lines), max_tokens=max_tokens) or {}
    answered = "matches" in res or "none" in res
    allowed = {c["rf"] for c in cands}
    matches = []
    for m in res.get("matches") or []:
        if isinstance(m, dict) and isinstance(m.get("rf"), str) and not m["rf"].startswith("rf:"):
            m["rf"] = "rf:" + m["rf"].strip()  # the model often drops the prefix of the address
        if isinstance(m, dict) and m.get("rf") in allowed and m.get("match") in ("full", "partial") and m["rf"] not in [x["rf"] for x in matches]:
            conf = m.get("confidence")
            conf = float(conf) if isinstance(conf, (int, float)) else 0.5
            matches.append({"rf": m["rf"], "match": m["match"], "confidence": round(max(0.0, min(1.0, conf)), 2),
                            "note": str(m.get("note") or "")[:400]})
    matches = matches[:3]
    match = "none" if not matches else ("full" if any(x["match"] == "full" for x in matches) else "partial")
    return {
        "ra_address": f"{hy['arlis_id']}:art{hy_art['number']}",
        "ra_base": f"{base}:art{hy_art['number']}",
        "ra_title": hy_art.get("title") or "",
        "rf_addresses": [x["rf"] for x in matches],
        "match": match,
        "matches": matches,
        "note": (matches[0]["note"] if matches else str(res.get("none") or "")
                 or ("" if answered else "the model gave no usable answer"))[:400],
        # an unanswered row is not a finding of "no match": the lawyer looks at it
        "review": (match == "partial" and max(x["confidence"] for x in matches) < REVIEW_BELOW) or not answered,
        "model": llm.MODEL,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--top", type=int, default=100)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--redo-none", action="store_true",
                    help="only the rows without a match: search wider and ask the model again, keep the rest")
    ap.add_argument("--hint", action="store_true",
                    help="with --redo-none: add the Russian articles the model names to the candidates")
    ap.add_argument("--also", default=str(REPO / "scripts" / "compare" / "test_articles.json"),
                    help="JSON list of base:artN to map besides the most cited (the test comparisons)")
    args = ap.parse_args()
    all_rows, used = [], set()
    also_path = Path(args.also)
    also = [x["ra"] for x in json.loads(also_path.read_text("utf-8"))] if also_path.exists() else []
    for base, conf in CODES.items():
        hy = next(json.load(open(p)) for p in glob.glob(str(ACTS / "*.json"))
                  if json.load(open(p))["lang"] == "hy" and (json.load(open(p)).get("base_id") or 0) == base)
        ru_id = (hy.get("translations") or {}).get("ru")
        ru = json.loads((ACTS / f"{ru_id}.json").read_text("utf-8")) if ru_id and (ACTS / f"{ru_id}.json").exists() else None
        hy_arts, ru_arts = ra_articles(hy), ra_articles(ru) if ru else {}
        index = Index(conf["rf"])
        jobs = []
        extra = [a.split(":art", 1)[1] for a in also if a.startswith(f"{base}:art")]
        numbers = list(dict.fromkeys(top_articles(base, args.top) + extra))
        picked = [hy_arts[n] for n in numbers if n in hy_arts and hy_arts[n].get("status") != "repealed"]
        old_path = OUT / f"{hy['arlis_id']}.json"
        old = {r["ra_base"]: r for r in json.loads(old_path.read_text("utf-8"))} if args.redo_none and old_path.exists() else {}
        keep = {k: r for k, r in old.items() if r["match"] != "none"}
        if args.redo_none:
            picked = [a for a in picked if f"{base}:art{a['number']}" not in keep]
        titles = ru_titles([a for a in picked if a["number"] not in ru_arts])
        for a in picked:
            r = ru_arts.get(a["number"])
            if r:
                query = f"{r.get('title') or ''} {r.get('title') or ''} {article_text(r, 500)}"
            else:
                query = " ".join([titles.get(a["number"], "")] * 3)
            cands = index.search(query, CANDIDATES_WIDE if args.redo_none else CANDIDATES) if query.strip() else []
            jobs.append((a, r, cands))
        if args.hint:
            with ThreadPoolExecutor(args.workers) as ex:
                hints = list(ex.map(lambda j: hinted(base, j[0], j[1], index), jobs))
            jobs = [(a, r, h + [c for c in cands if c not in h]) for (a, r, cands), h in zip(jobs, hints)]
        with ThreadPoolExecutor(args.workers) as ex:
            tokens = 9000 if args.redo_none else 6000
            rows = list(ex.map(lambda j: judge(base, hy, j[0], j[1], j[2], tokens) if j[2] else {
                "ra_address": f"{hy['arlis_id']}:art{j[0]['number']}", "ra_base": f"{base}:art{j[0]['number']}", "ra_title": j[0].get("title") or "",
                "rf_addresses": [], "match": "none", "matches": [], "note": "no search query: the article is not in the translation and its title was not translated",
                "review": True, "model": None}, jobs))
        if args.redo_none:
            redone = {r["ra_base"]: r for r in rows}
            rows = [keep.get(k) or redone.get(k) or old[k] for k in old] + [r for k, r in redone.items() if k not in old]
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f"{hy['arlis_id']}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), "utf-8")
        c = collections.Counter(r["match"] for r in rows)
        print(f"{conf['name']} ({hy['arlis_id']}): {len(rows)} articles {dict(c)}, to review {sum(r['review'] for r in rows)}",
              file=sys.stderr)
        all_rows += rows
        used |= {a for r in rows for a in r["rf_addresses"]}
    publish(all_rows, used)
    return 0


def publish(rows: list[dict], used: set[str]) -> None:
    """The site's working set: the map and the Russian articles it points to (full texts)."""
    acts = {}
    for p in glob.glob(str(RF / "*.json")):
        a = json.load(open(p))
        acts[a["rf_id"]] = a
    out_articles = {}
    for addr in sorted(used):
        _, nd, art = addr.split(":", 2)
        act = acts[nd]
        a = next(x for x in rf_articles(act["structure"]) if x["number"] == art[3:])
        out_articles[addr] = {"act": {k: act[k] for k in ("rf_id", "short_title", "title", "number", "edition_as_of",
                                                         "source_url", "fetched_at")},
                              "article": a}
    PUBLIC.mkdir(parents=True, exist_ok=True)
    # keyed by base act and article ("51:art113"), so that a new edition of the Armenian code keeps its map
    (PUBLIC / "concordance.json").write_text(json.dumps({r["ra_base"]: r for r in rows}, ensure_ascii=False), "utf-8")
    (PUBLIC / "articles.json").write_text(json.dumps(out_articles, ensure_ascii=False), "utf-8")
    print(f"public/data/rf: {len(rows)} Armenian articles, {len(out_articles)} Russian articles", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
