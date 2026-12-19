"""Build the prototype working set in public/data/ from scripts/public_set.txt.

    python scripts/build_public_set.py            # uses cached arlis.am pages (run fetch_updates.py --public-set first)
    python scripts/build_public_set.py --offline  # only what is already in data/processed (dump editions)

For each base act id in public_set.txt:
  1. the current Armenian edition from arlis.am (scripts/arlis/fetch_updates.py, cached);
     if arlis.am is unavailable, the latest edition in the 2023 dump;
  2. its translations: those linked on the live card, otherwise the latest ru/en translation of
     any edition in the dump. A translation made for an older edition is kept but marked
     `translation_outdated: true` with `translation_of` = the edition it translates.

Writes public/data/acts/{arlis_id}.json and public/data/index.json.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.arlis.fetch_updates import fetch_latest, read_public_set  # noqa: E402
from scripts.arlis.validate import iter_articles  # noqa: E402

PROCESSED = ROOT / "data" / "processed"
PUBLIC = ROOT / "public" / "data"


def load_index() -> list[dict]:
    return json.loads((PROCESSED / "index.json").read_text("utf-8"))


def summary(act: dict) -> dict:
    return {
        "arlis_id": act["arlis_id"],
        "lang": act["lang"],
        "number": act["number"],
        "type": act["type"],
        "title": act["title"],
        "status": act["status"],
        "dates": act["dates"],
        "base_id": act.get("base_id"),
        "original_id": act.get("original_id"),
        "translations": act.get("translations", {}),
        "translation_outdated": act.get("translation_outdated", False),
        "edition_valid": act.get("edition_valid"),
        "data_source": act.get("data_source"),
        "fetched_at": act.get("fetched_at"),
        "articles": sum(1 for _ in iter_articles(act.get("structure", []))),
        "organ": (act.get("organs") or {}).get("enacted_by"),
        "last_change": last_change(act),
    }


def last_change(act: dict) -> dict | None:
    """Newest amendment listed for the act, for "recent changes" lists."""
    eds = [e for e in act.get("editions") or [] if e.get("date")]
    if not eds:
        return None
    e = max(eds, key=lambda e: e["date"])
    return {"date": e["date"], "changing_act": e.get("changing_act"), "changing_act_id": e.get("changing_act_id")}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()

    index = load_index()
    by_base: dict[int, list[dict]] = {}
    for r in index:
        if r.get("base_id"):
            by_base.setdefault(r["base_id"], []).append(r)
    by_id = {r["id"]: r for r in index}

    client = None
    if not args.offline:
        from scripts.common.http import PoliteClient

        client = PoliteClient()

    if (PUBLIC / "acts").exists():
        shutil.rmtree(PUBLIC / "acts")
    (PUBLIC / "acts").mkdir(parents=True)

    out_rows, problems = [], []
    for base in read_public_set():
        acts: list[dict] = []
        if client:
            acts = fetch_latest(client, base, translations=True)
        if not acts:  # fall back to the dump
            cands = [r for r in by_base.get(base, []) if r["lang"] == "hy" and r["has_body"]]
            if not cands:
                problems.append(f"{base}: not found on arlis.am nor in the dump")
                continue
            latest = max(cands, key=lambda r: r["id"])
            acts = [json.loads((PROCESSED / "acts" / f"{latest['id']}.json").read_text("utf-8"))]
            problems.append(f"{base}: arlis.am unavailable, using dump edition {latest['id']}")
        main_act = acts[0]
        main_act["base_id"] = base

        have_langs = {a["lang"] for a in acts}
        # translations of older editions from the dump
        for lg in ("ru", "en"):
            if lg in have_langs:
                continue
            trs = []
            for r in by_base.get(base, []):
                tid = r["translations"].get(lg)
                if tid and tid in by_id and by_id[tid]["has_body"]:
                    trs.append((r["id"], tid))
            # translations that are their own originals (no parent) link back via versions
            if not trs:
                continue
            hy_edition, tid = max(trs, key=lambda x: x[1])
            tr = json.loads((PROCESSED / "acts" / f"{tid}.json").read_text("utf-8"))
            tr["base_id"] = base
            tr["translation_of"] = hy_edition
            tr["translation_outdated"] = hy_edition != main_act["arlis_id"]
            acts.append(tr)
            main_act.setdefault("translations", {})[lg] = tid

        for a in acts:
            if a is not main_act:
                a["original_id"] = main_act["arlis_id"]
            (PUBLIC / "acts" / f"{a['arlis_id']}.json").write_text(
                json.dumps(a, ensure_ascii=False, separators=(",", ":")), "utf-8"
            )
            out_rows.append(summary(a))

    (PUBLIC / "index.json").write_text(json.dumps(out_rows, ensure_ascii=False, indent=1), "utf-8")
    size = sum(p.stat().st_size for p in (PUBLIC / "acts").glob("*.json"))
    print(f"{len(out_rows)} documents ({sum(1 for r in out_rows if r['lang'] == 'hy')} Armenian), {size / 1e6:.1f} MB")
    for p in problems:
        print("  !", p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
