"""Russian federal acts for comparison only (step 16), from ips.pravo.gov.ru.

For each act of the list: search by its name, take the document whose adoption line carries the
act's number, read its card (editions; the one marked "actual" is the text in force), download
the text and parse it (parse_ips.py). Polite client: 1 request a second, our User-Agent, cache
in data/raw/http_cache (a re-run downloads nothing). Writes data/processed/rf/acts/{nd}.json and
data/processed/rf/index.json.

    python3 -m scripts.rf.fetch_acts [--only 102074279] [--refresh]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from scripts.common.http import PoliteClient
from scripts.rf.parse_ips import articles, parse

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "processed" / "rf" / "acts"
API = "http://ips.pravo.gov.ru/api/ips/legislation"
BPA = "c000000000"
PREFIX = "1000000000"

# (short key, name to search, number in the adoption line, Russian short title)
ACTS = [
    ("tk", "Трудовой кодекс Российской Федерации", "197-ФЗ", "ТК РФ"),
    ("gk1", "Гражданский кодекс Российской Федерации. Часть первая", "51-ФЗ", "ГК РФ (часть первая)"),
    ("gk2", "Гражданский кодекс Российской Федерации. Часть вторая", "14-ФЗ", "ГК РФ (часть вторая)"),
    ("gk3", "Гражданский кодекс Российской Федерации. Часть третья", "146-ФЗ", "ГК РФ (часть третья)"),
    ("gk4", "Гражданский кодекс Российской Федерации. Часть четвертая", "230-ФЗ", "ГК РФ (часть четвертая)"),
    ("nk1", "Налоговый кодекс Российской Федерации. Часть первая", "146-ФЗ", "НК РФ (часть первая)"),
    ("nk2", "Налоговый кодекс Российской Федерации. Часть вторая", "117-ФЗ", "НК РФ (часть вторая)"),
    ("gpk", "Гражданский процессуальный кодекс Российской Федерации", "138-ФЗ", "ГПК РФ"),
    ("sk", "Семейный кодекс Российской Федерации", "223-ФЗ", "СК РФ"),
    ("zhk", "Жилищный кодекс Российской Федерации", "188-ФЗ", "ЖК РФ"),
    ("ooo", "Об обществах с ограниченной ответственностью", "14-ФЗ", "Закон об ООО"),
    ("reg", "О государственной регистрации юридических лиц и индивидуальных предпринимателей", "129-ФЗ",
     "Закон о госрегистрации юрлиц и ИП"),
]


def find(client: PoliteClient, name: str, number: str) -> dict | None:
    r = client.post(f"{API}/search.json", {"name": name, "in_all_redactions": "false", "case_sensitive": "false",
                                           "group": "false", "bpas": BPA, "page": "1", "sort": "relevance",
                                           "limit": "20"})
    docs = r.json().get("docs") or []
    norm = lambda s: re.sub(r"\s+", " ", s or "").strip().lower().replace("ё", "е")
    for d in docs:
        if norm(d.get("name")) == norm(name) and f"№ {number}" in (d.get("adoption") or ""):
            return d
    return None


def fetch(client: PoliteClient, key: str, name: str, number: str, short: str, refresh: bool) -> dict | None:
    doc = find(client, name, number)
    if not doc:
        print(f"{key}: not found", file=sys.stderr)
        return None
    nd_full, h = doc["nd"], doc["hash"]
    nd = nd_full[len(PREFIX):] if nd_full.startswith(PREFIX) else nd_full
    card = client.get(f"{API}/document_card.json", params={"hash": h}, refresh=refresh).json()
    reds = card.get("redactions") or []
    actual = next((x for x in reds if x.get("actual")), reds[-1] if reds else {})
    url = f"{API}/document?bpa={BPA}&nd={nd_full}&hash={h}&target_format=html"
    page = client.get(url, refresh=refresh)
    if not page.ok:
        print(f"{key}: text HTTP {page.status_code}", file=sys.stderr)
        return None
    parsed = parse(page.text)
    m = re.search(r"от (\d\d)\.(\d\d)\.(\d{4})\s*$", parsed["page_title"])
    as_of = f"{m[3]}-{m[2]}-{m[1]}" if m else None
    dd = doc.get("docdate") or ""
    act = {
        "rf_id": nd, "country": "RU", "lang": "ru", "key": key, "short_title": short,
        "number": number, "title": parsed["title"] or doc["name"], "type": "code" if "кодекс" in name.lower() else "law",
        "status": "active" if (doc.get("state") or "").startswith("Действует") else "unknown",
        "state": doc.get("state"),
        "dates": {"adopted": f"{dd[6:10]}-{dd[3:5]}-{dd[0:2]}" if dd else None},
        "edition_as_of": as_of, "edition_name": actual.get("redname"),
        "source_url": f"http://pravo.gov.ru/proxy/ips/?docbody=&nd={nd}",
        "fetch_url": url, "data_source": "ips.pravo.gov.ru", "fetched_at": page.fetched_at,
        "comparison_only": True,
        "preamble": parsed["preamble"], "structure": parsed["structure"],
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{nd}.json").write_text(json.dumps(act, ensure_ascii=False), "utf-8")
    n = sum(1 for _ in articles(act["structure"]))
    print(f"{key}: {nd} {act['title']} — {n} articles, as of {as_of}", file=sys.stderr)
    return {k: act[k] for k in ("rf_id", "key", "short_title", "number", "title", "type", "status", "edition_as_of",
                                "source_url", "fetched_at")} | {"articles": n}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*", help="keys (tk, gk1, …)")
    ap.add_argument("--refresh", action="store_true", help="download the texts again (monthly update)")
    args = ap.parse_args()
    client = PoliteClient(timeout=120)
    index = []
    for key, name, number, short in ACTS:
        if args.only and key not in args.only:
            continue
        r = fetch(client, key, name, number, short, args.refresh)
        if r:
            index.append(r)
    idx_path = OUT.parent / "index.json"
    old = {x["key"]: x for x in json.loads(idx_path.read_text("utf-8"))} if idx_path.exists() and args.only else {}
    old.update({x["key"]: x for x in index})
    idx_path.write_text(json.dumps(list(old.values()), ensure_ascii=False, indent=1), "utf-8")
    print(f"{len(index)} acts; requests sent {client.network_requests}; "
          f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
