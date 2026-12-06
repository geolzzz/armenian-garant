"""Step 16: «Отличие от России» for editorial answers on the topics relocants ask about.

For a published answer on labour, company, tax or property, the first cited Armenian article that
has a Russian counterpart in the map (public/data/rf/concordance.json) is compared with it through
the site's own check (POST /api/compare-rf: every quote verbatim on both sides, claims checked by a
second model), once per interface language. Written to faq/rf/{id}.json; scripts/faq/build_public
publishes it next to the answer. An answer whose comparison failed or found nothing gets no block.

    python3 -m scripts.compare.faq_rf --server http://localhost:3130 [--only id ...] [--redo]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"
OUT = FAQ / "rf"
MAP = REPO / "public" / "data" / "rf" / "concordance.json"
ACTS = REPO / "public" / "data" / "acts"
TOPICS = {"labour", "company", "tax", "property"}
LANGS = ("hy", "ru", "en")


def compare(server: str, address: str, lang: str) -> dict | None:
    req = urllib.request.Request(f"{server}/api/compare-rf", method="POST",
                                 data=json.dumps({"address": address, "lang": lang}).encode(),
                                 headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001 - a failed comparison only means no block
        print(f"  {address} {lang}: {e}", file=sys.stderr)
        return None


def base_of(arlis_id: int, cache: dict[int, int]) -> int:
    if arlis_id not in cache:
        p = ACTS / f"{arlis_id}.json"
        cache[arlis_id] = (json.loads(p.read_text("utf-8")).get("base_id") or arlis_id) if p.exists() else arlis_id
    return cache[arlis_id]


def candidates(answer: dict, mapping: dict, bases: dict[int, int]) -> list[str]:
    out = []
    for n in answer.get("norms") or []:
        m = re.match(r"(\d+):art([\w.-]+)", n.get("address") or "")
        if not m:
            continue
        address = f"{m[1]}:art{m[2]}"
        row = mapping.get(f"{base_of(int(m[1]), bases)}:art{m[2]}")
        if row and row.get("rf_addresses") and address not in out:
            out.append(address)
    return out


def one(server: str, answer: dict, articles: list[str]) -> dict | None:
    for address in articles[:2]:
        by_lang = {}
        for lang in LANGS:
            res = compare(server, address, lang)
            if not res or res.get("status") != "ok" or not (res.get("differences") or res.get("same")):
                break
            by_lang[lang] = res
        if len(by_lang) == len(LANGS):
            return {"id": answer["id"], "address": address, "by_lang": by_lang,
                    "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default="http://localhost:3123")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()
    mapping = json.loads(MAP.read_text("utf-8"))
    OUT.mkdir(exist_ok=True)
    bases: dict[int, int] = {}
    jobs = []
    for p in sorted((FAQ / "answers").glob("*.json")):
        a = json.loads(p.read_text("utf-8"))
        if a.get("topic") not in TOPICS or a.get("status") not in ("auto_verified", "lawyer_approved"):
            continue
        if args.only and a["id"] not in args.only:
            continue
        if (OUT / f"{a['id']}.json").exists() and not args.redo:
            continue
        arts = candidates(a, mapping, bases)
        if arts:
            jobs.append((a, arts))
    print(f"{len(jobs)} answers to compare", file=sys.stderr)
    done = 0
    with ThreadPoolExecutor(args.workers) as ex:
        for a, res in zip([j[0] for j in jobs], ex.map(lambda j: one(args.server, *j), jobs)):
            if res:
                (OUT / f"{a['id']}.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), "utf-8")
                done += 1
                print(f"ok {a['id']} {res['address']}", file=sys.stderr, flush=True)
            else:
                (OUT / f"{a['id']}.json").unlink(missing_ok=True)
                print(f"none {a['id']}", file=sys.stderr, flush=True)
    print(f"{done} of {len(jobs)} answers have a comparison -> {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
