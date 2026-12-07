"""Loads court practice, editorial answers and the RA-RF map into PostgreSQL (step 15;
db/migrations/0003).

    python3 -m scripts.db.import_side                 all three
    python3 -m scripts.db.import_side --only faq rf   some of them

Each set is replaced whole in one transaction, so a run never leaves half a set and can be
repeated at any time (after scripts/faq/build_public.py, scripts/practice/*, scripts/compare/*).
Practice: the list, positions and acts come from public/data/practice; the texts and the cited
norms of every decision from data/processed/practice when it is present (the norms are stored by
base act, so practice shows on the current edition of any act). Without data/processed, decisions
keep the committed texts only and the norms come from public/data/practice/by_norm.
The parties of a decision are never stored (CLAUDE.md, rule 5).
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from scripts.db.conn import connect

REPO = Path(__file__).resolve().parents[2]
PUBLIC = REPO / "public" / "data"
PROCESSED = REPO / "data" / "processed" / "practice"
DECISION_ID = re.compile(r"^(cass|cc)-(\d{1,6})$")


def read(path: Path):
    return json.loads(path.read_text("utf-8")) if path.exists() else None


def dumps(x) -> str:
    return json.dumps(x, ensure_ascii=False)


def iso_date(x) -> str | None:
    return x if isinstance(x, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", x) else None


def load_practice(conn) -> str:
    index = read(PUBLIC / "practice" / "index.json") or []
    positions = read(PUBLIC / "practice" / "positions.json") or {}
    acts = read(PUBLIC / "practice" / "acts.json") or {}
    have_processed = PROCESSED.exists()
    decisions, norms = [], []
    for item in index:
        did = item["id"]
        m = DECISION_ID.match(did)
        if not m:
            continue
        raw = read(PROCESSED / ("cassation" if m[1] == "cass" else "concourt") / f"{m[2]}.json") if have_processed else None
        doc = read(PUBLIC / "practice" / "decisions" / f"{did}.json")
        if doc is None and raw is not None:
            doc = {k: v for k, v in raw.items() if k not in ("parties", "api_url")}
            doc["title"] = item.get("title")
        if doc is not None:
            doc.pop("parties", None)
        decisions.append((did, item.get("court") or "", item.get("chamber"), iso_date(item.get("date")),
                          dumps(item), dumps(doc) if doc is not None else None,
                          dumps(positions[did]) if did in positions else None))
        for x in (raw or {}).get("norms") or []:
            if x.get("base") and x.get("article"):
                norms.append((did, int(x["base"]), str(x["article"]), x.get("part"), x.get("point"),
                               x.get("edition_id"), max(int(x.get("count") or 1), 1), bool(x.get("tagged"))))
    if not have_processed:
        # the committed links: by working-set act id -> base act
        bases = dict(conn.execute("SELECT arlis_id, COALESCE(base_id, arlis_id) FROM acts").fetchall())
        known = {d[0] for d in decisions}
        for f in sorted((PUBLIC / "practice" / "by_norm").glob("*.json")):
            base = bases.get(int(f.stem))
            if base is None:
                continue
            for art, entries in json.loads(f.read_text("utf-8")).items():
                for e in entries:
                    if e["id"] in known:
                        norms.append((e["id"], base, art, e.get("part"), e.get("point"), e.get("edition_id"),
                                      max(int(e.get("count") or 1), 1), bool(e.get("tagged"))))
    with conn.transaction():
        conn.execute("TRUNCATE decisions, decision_norms, practice_acts")
        with conn.cursor().copy("COPY decisions (id, court, chamber, date, summary, doc, positions) FROM STDIN") as cp:
            for row in decisions:
                cp.write_row(row)
        with conn.cursor().copy(
            "COPY decision_norms (decision_id, base_id, article, part, point, edition_id, count, tagged) FROM STDIN"
        ) as cp:
            for row in norms:
                cp.write_row(row)
        with conn.cursor().copy("COPY practice_acts (key, data) FROM STDIN") as cp:
            for k, v in acts.items():
                cp.write_row((k, dumps(v)))
    with_text = sum(1 for d in decisions if d[5])
    return (f"practice: {len(decisions)} decisions ({with_text} with text), {len(norms)} cited norms"
            f"{'' if have_processed else ' (from public by_norm: data/processed is absent)'}, {len(acts)} acts")


def load_faq(conn) -> str:
    questions = read(PUBLIC / "faq" / "questions.json") or []
    tree = read(PUBLIC / "faq" / "tree.json")
    by_article = read(PUBLIC / "faq" / "by_article.json") or {}
    answers = {p.stem: p.read_text("utf-8") for p in sorted((PUBLIC / "faq" / "answers").glob("*.json"))}
    ids = {q["id"] for q in questions}
    missing = sorted(set(answers) - ids)
    if missing:
        raise SystemExit(f"answers without a question: {missing[:5]}")
    with conn.transaction():
        conn.execute("TRUNCATE faq_questions, faq_answers, faq_norms")
        conn.execute("DELETE FROM site_documents WHERE key = 'faq_tree'")
        with conn.cursor().copy("COPY faq_questions (id, ord, data) FROM STDIN") as cp:
            for i, q in enumerate(questions):
                cp.write_row((q["id"], i, dumps(q)))
        with conn.cursor().copy("COPY faq_answers (id, data) FROM STDIN") as cp:
            for aid, raw in answers.items():
                cp.write_row((aid, raw))
        with conn.cursor().copy("COPY faq_norms (article, answer_id) FROM STDIN") as cp:
            for art, aids in by_article.items():
                for aid in dict.fromkeys(aids):
                    if aid in answers:
                        cp.write_row((art, aid))
        if tree is not None:
            conn.execute("INSERT INTO site_documents (key, data) VALUES ('faq_tree', %s::jsonb)", (dumps(tree),))
    return f"faq: {len(questions)} questions, {len(answers)} published answers, {len(by_article)} articles cited"


def load_rf(conn) -> str:
    concordance = read(PUBLIC / "rf" / "concordance.json") or {}
    articles = read(PUBLIC / "rf" / "articles.json") or {}
    with conn.transaction():
        conn.execute("TRUNCATE rf_concordance, rf_articles")
        with conn.cursor().copy("COPY rf_concordance (key, data) FROM STDIN") as cp:
            for k, v in concordance.items():
                cp.write_row((k, dumps(v)))
        with conn.cursor().copy("COPY rf_articles (key, data) FROM STDIN") as cp:
            for k, v in articles.items():
                cp.write_row((k, dumps(v)))
    return f"rf: {len(concordance)} RA articles in the map, {len(articles)} Russian articles"


LOADERS = {"practice": load_practice, "faq": load_faq, "rf": load_rf}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", choices=sorted(LOADERS))
    args = ap.parse_args()
    with connect() as conn:
        for name in args.only or LOADERS:
            print(LOADERS[name](conn), flush=True)


if __name__ == "__main__":
    main()
