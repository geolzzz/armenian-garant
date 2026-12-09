"""Loads data/processed/acts/*.json into PostgreSQL (step 15, stage 1; docs/backend-plan.md, section 2).

    python3 -m scripts.db.import_acts                     every act; unchanged files are skipped
    python3 -m scripts.db.import_acts --since 2026-12-01  only files modified since that date
    python3 -m scripts.db.import_acts --ids 29 233594     these acts
    python3 -m scripts.db.import_acts --verify            compare the database with the files

Safe to run again: an act whose file has the same sha256 as the stored one is not touched; a
changed act is replaced whole (row, units, editions, relations) in one transaction; then the
current edition of each act is recomputed (refresh_current(), db/migrations/0002) and the search
vectors of the new units are filled by scripts/db/index_search.ts.
The database comes from DATABASE_URL (scripts/db/conn.py).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from scripts.db.conn import connect

REPO = Path(__file__).resolve().parents[2]
ACTS = REPO / "data" / "processed" / "acts"
CHUNK = 200


# ---- what the interface needs next to the document (same as lib/data/file-source.ts)

def count_articles(nodes: list[dict]) -> int:
    return sum((n.get("kind") == "article") + count_articles(n.get("children") or []) for n in nodes)


def last_change(act: dict) -> dict | None:
    newest = None
    for e in act.get("editions") or []:
        if e.get("date") and (newest is None or e["date"] > newest["date"]):
            newest = e
    if not newest:
        return None
    return {"date": newest["date"], "changing_act": newest.get("changing_act"),
            "changing_act_id": newest.get("changing_act_id")}


def summary(act: dict) -> dict:
    """ActSummary, as toSummary() in lib/data/file-source.ts."""
    return {
        "arlis_id": act["arlis_id"], "lang": act["lang"], "number": act.get("number") or "",
        "type": act.get("type"), "title": act.get("title") or "", "status": act.get("status"),
        "dates": act.get("dates") or {}, "base_id": act.get("base_id"), "original_id": act.get("original_id"),
        "translations": act.get("translations") or {}, "edition_valid": act.get("edition_valid"),
        "data_source": act.get("data_source"), "fetched_at": act.get("fetched_at"),
        "translation_outdated": bool(act.get("translation_outdated")),
        "articles": count_articles(act.get("structure") or []),
        "organ": (act.get("organs") or {}).get("enacted_by"),
        "last_change": last_change(act),
    }


def year(dates: dict) -> int | None:
    d = dates.get("adopted") or dates.get("signed") or dates.get("in_force")
    return int(d[:4]) if d and d[:4].isdigit() else None


def iso_date(x) -> str | None:
    """A date column takes YYYY-MM-DD only; anything else is left to the document."""
    if isinstance(x, str) and len(x) == 10 and x[4] == "-" and x[7] == "-":
        return x
    return None


# ---- units

def part_text(part: dict) -> str:
    lines = [part.get("text") or ""]
    for pt in part.get("points") or []:
        lines.append(f"{pt.get('number')}) {pt.get('text') or ''}")
        for sp in pt.get("subpoints") or []:
            lines.append(f"{sp.get('number')}) {sp.get('text') or ''}")
    return "\n".join(x for x in lines if x)


def article_text(node: dict) -> str:
    out = list(node.get("intro") or [])
    for p in node.get("parts") or []:
        t = part_text(p)
        out.append(t if not p.get("numbered", True) else f"{p.get('number')}. {t}")
    return "\n".join(x for x in out if x)


def units(act: dict) -> tuple[list[tuple], int]:
    """Rows (address, base_address, kind, article, part, point, subpoint, title, text, status, ord)
    and the number of unit numbers that repeat inside the act."""
    aid, base = act["arlis_id"], act.get("base_id")
    rows: list[tuple] = []
    seen: set[str] = set()
    repeats = 0

    def addr(key: str) -> tuple[str | None, str | None]:
        nonlocal repeats
        a = f"{aid}:{key}"
        if a in seen:
            repeats += 1
            return None, None
        seen.add(a)
        return a, (f"{base}:{key}" if base else None)

    def add(address, base_address, kind, art, part, point, sub, title, text, status):
        rows.append((address, base_address, kind, art, part, point, sub, title, text, status, len(rows)))

    def walk(nodes: list[dict]) -> None:
        for n in nodes:
            if n.get("kind") == "article":
                art = str(n.get("number") or "")
                a, b = addr(f"art{art}")
                add(a, b, "article", art, None, None, None, n.get("title"), article_text(n), n.get("status"))
                for p in n.get("parts") or []:
                    pn = str(p.get("number") or "")
                    a, b = addr(f"art{art}:p{pn}")
                    add(a, b, "part", art, pn, None, None, None, part_text(p), None)
                    for pt in p.get("points") or []:
                        ptn = str(pt.get("number") or "")
                        a, b = addr(f"art{art}:p{pn}:pt{ptn}")
                        add(a, b, "point", art, pn, ptn, None, None, pt.get("text") or "", None)
                        for sp in pt.get("subpoints") or []:
                            add(None, None, "subpoint", art, pn, ptn, str(sp.get("number") or ""), None,
                                sp.get("text") or "", None)
            walk(n.get("children") or [])

    walk(act.get("structure") or [])
    for p in act.get("parts") or []:
        add(None, None, "body", None, str(p.get("number") or ""), None, None, None, part_text(p), None)
    for i, x in enumerate(act.get("annexes") or [], 1):
        add(None, None, "annex", None, str(i), None, None, x.get("title"), x.get("text") or "", None)
    return rows, repeats


# ---- loading

ACT_COLUMNS = ("arlis_id, base_id, original_id, lang, number, type, title, status, organ, adopted, signed, "
               "in_force, lost_force, year, edition_from, edition_to, doc_kind, data_source, source_url, "
               "fetched_at, summary, doc, content_hash")
UPSERT = (f"INSERT INTO acts ({ACT_COLUMNS}, imported_at) VALUES ({', '.join(['%s'] * 20)}, %s::jsonb, %s::jsonb, %s, now()) "
          "ON CONFLICT (arlis_id) DO UPDATE SET "
          + ", ".join(f"{c} = EXCLUDED.{c}" for c in ACT_COLUMNS.split(", ")[1:]) + ", imported_at = now()")


def load_one(conn, raw: bytes, digest: str) -> int:
    act = json.loads(raw)
    aid = act["arlis_id"]
    dates = act.get("dates") or {}
    ev = act.get("edition_valid") or {}
    rows, repeats = units(act)
    with conn.transaction():
        conn.execute("DELETE FROM units WHERE arlis_id = %s", (aid,))
        conn.execute("DELETE FROM editions WHERE arlis_id = %s", (aid,))
        conn.execute("DELETE FROM relations WHERE from_id = %s", (aid,))
        conn.execute(UPSERT, (
            aid, act.get("base_id"), act.get("original_id") or aid, act["lang"], act.get("number") or "",
            act.get("type"), act.get("title") or "", act.get("status"), (act.get("organs") or {}).get("enacted_by"),
            iso_date(dates.get("adopted")), iso_date(dates.get("signed")), iso_date(dates.get("in_force")),
            iso_date(dates.get("lost_force")), year(dates), iso_date(ev.get("from")), iso_date(ev.get("to")),
            act.get("doc_kind"), act.get("data_source") or "unknown", act.get("source_url"), act.get("fetched_at"),
            json.dumps(summary(act), ensure_ascii=False), raw.decode("utf-8"), digest,
        ))
        with conn.cursor().copy(
            "COPY units (arlis_id, address, base_address, kind, article, part, point, subpoint, title, text, status, ord) FROM STDIN"
        ) as cp:
            for r in rows:
                cp.write_row((aid, *r))
        with conn.cursor().copy(
            "COPY editions (arlis_id, ord, date, changing_act_id, changing_act, consolidated_id, consolidated_available) FROM STDIN"
        ) as cp:
            for i, e in enumerate(act.get("editions") or []):
                cp.write_row((aid, i, iso_date(e.get("date")), e.get("changing_act_id"), e.get("changing_act"),
                              e.get("consolidated_id"), bool(e.get("consolidated_available"))))
        rel = {(k, int(t)) for k, ids in (act.get("relations") or {}).items() for t in ids or [] if str(t).isdigit()}
        with conn.cursor().copy("COPY relations (from_id, kind, to_id) FROM STDIN") as cp:
            for k, t in sorted(rel):
                cp.write_row((aid, k, t))
    return repeats


def load_chunk(paths: list[str]) -> dict:
    stats = {"loaded": 0, "skipped": 0, "failed": [], "repeats": 0}
    with connect() as conn:
        ids = [int(Path(p).stem) for p in paths]
        stored = dict(conn.execute("SELECT arlis_id, content_hash FROM acts WHERE arlis_id = ANY(%s)", (ids,)).fetchall())
        conn.commit()
        for p, aid in zip(paths, ids):
            try:
                raw = Path(p).read_bytes()
                digest = hashlib.sha256(raw).hexdigest()
                if stored.get(aid) == digest:
                    stats["skipped"] += 1
                    continue
                stats["repeats"] += load_one(conn, raw, digest)
                stats["loaded"] += 1
            except Exception as err:  # one bad file must not stop the run; it is listed at the end
                conn.rollback()
                stats["failed"].append(f"{aid}: {type(err).__name__}: {str(err)[:160]}")
    return stats


def verify() -> None:
    """The database against the files, and the norm addresses the site cites against the units."""
    files = {int(p.stem) for p in ACTS.glob("*.json")}
    with connect() as conn:
        db = {r[0] for r in conn.execute("SELECT arlis_id FROM acts")}
        n_units, n_addr = conn.execute("SELECT count(*), count(address) FROM units").fetchone()
        print(f"files {len(files)}, acts in the database {len(db)}; missing {len(files - db)}, extra {len(db - files)}")
        print(f"units {n_units}, with a norm address {n_addr}")
        cited: set[str] = set()
        faq = REPO / "public" / "data" / "faq" / "answers"
        for p in faq.glob("*.json"):
            a = json.loads(p.read_text("utf-8"))
            for n in a.get("norms") or []:
                if n.get("address"):
                    cited.add(n["address"])
        if cited:
            found = {r[0] for r in conn.execute("SELECT address FROM units WHERE address = ANY(%s)", (sorted(cited),))}
            acts_only = {c for c in cited if ":" not in c}
            missing = sorted(cited - found - acts_only)
            print(f"norm addresses cited by editorial answers: {len(cited)}, not found: {len(missing)}"
                  + (f" ({', '.join(missing[:10])})" if missing else ""))
    if files - db:
        sys.exit(1)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", help="only files modified on or after YYYY-MM-DD")
    ap.add_argument("--ids", nargs="*", type=int)
    ap.add_argument("--limit", type=int, help="first N files (for a trial)")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    if args.verify:
        verify()
        return
    if args.ids:
        paths = [str(ACTS / f"{i}.json") for i in args.ids]
    else:
        paths = sorted(str(p) for p in ACTS.glob("*.json"))
        if args.since:
            t = datetime.fromisoformat(args.since).replace(tzinfo=timezone.utc).timestamp()
            paths = [p for p in paths if Path(p).stat().st_mtime >= t]
    if args.limit:
        paths = paths[: args.limit]
    chunks = [paths[i:i + CHUNK] for i in range(0, len(paths), CHUNK)]
    total = {"loaded": 0, "skipped": 0, "failed": [], "repeats": 0}
    t0 = time.time()
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for i, s in enumerate(pool.map(load_chunk, chunks), 1):
            for k in ("loaded", "skipped", "repeats"):
                total[k] += s[k]
            total["failed"] += s["failed"]
            if i % 25 == 0 or i == len(chunks):
                done = total["loaded"] + total["skipped"] + len(total["failed"])
                rate = done / max(time.time() - t0, 1)
                print(f"{done}/{len(paths)} acts, loaded {total['loaded']}, unchanged {total['skipped']}, "
                      f"failed {len(total['failed'])}, {rate:.0f}/s", flush=True)
    if total["loaded"]:
        with connect() as conn:
            changed = conn.execute("SELECT refresh_current()").fetchone()[0]
            amending = conn.execute("SELECT refresh_amending()").fetchone()[0]
            conn.commit()
        print(f"current editions recomputed: {changed} acts changed; amending flag changed on {amending}")
    print(f"done in {time.time() - t0:.0f} s: loaded {total['loaded']}, unchanged {total['skipped']}, "
          f"failed {len(total['failed'])}, repeated unit numbers {total['repeats']}")
    for f in total["failed"][:30]:
        print("  failed", f)


if __name__ == "__main__":
    main()
