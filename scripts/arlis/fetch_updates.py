"""Fetch acts from arlis.am: current editions and documents newer than the 2023 dump.

    python scripts/arlis/fetch_updates.py --ids 29 109017          # latest edition of these acts
    python scripts/arlis/fetch_updates.py --public-set              # every act in scripts/public_set.txt
    python scripts/arlis/fetch_updates.py --new-since-dump [--max N] # crawl ids after the dump (~16 h at 1 req/s)

`--ids` takes base (original) act ids; `/hy/acts/{id}/latest` resolves to the current
consolidated edition. Translations linked on the card are fetched too (`--no-translations`
to skip). All HTTP goes through scripts.common.http.PoliteClient: 1 req/s per host, disk
cache in data/raw/http_cache, robots.txt, retries. Re-running reuses the cache; pass
--refresh for a real update run.

Result: data/processed/acts/{arlis_id}.json in the same format as parse_structure.py,
with data_source "arlis.am" and the real fetched_at.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import lxml.html

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.arlis.preamble import clean_preamble  # noqa: E402
from scripts.arlis.parse_structure import LANG, STATUS, TYPE, doc_kind, iso  # noqa: E402
from scripts.arlis.textparse import html_to_lines, normalize, parse_lines  # noqa: E402
from scripts.arlis.validate import check_act, iter_articles  # noqa: E402
from scripts.common.http import PoliteClient  # noqa: E402

BASE = "https://www.arlis.am"
OUT = ROOT / "data" / "processed" / "acts"
DUMP_MAX_ID = 176399
_ACT_HREF = re.compile(r"/(?:hy|ru|en)/acts/(\d+)")
_INTERVAL = re.compile(r"\((\d{2}\.\d{2}\.\d{4})\s*-\s*([^)]*)\)")

INFO_KEYS = {
    "Համար": "number", "Номер": "number", "Number": "number",
    "Տիպ": "type", "Тип": "type", "Type": "type",
    "Փաստաթղթի տեսակ": "doc_type", "Тип документа": "doc_type", "Document type": "doc_type",
    "Կարգավիճակ": "status", "Статус": "status", "Status": "status",
    "Սկզբնաղբյուր": "source", "Источник": "source", "Source": "source",
    "Ընդունող մարմին": "enacted_by", "Ընդունման ամսաթիվ": "adopted", "Ընդունման վայր": "place",
    "Ստորագրող մարմին": "signed_by", "Ստորագրման ամսաթիվ": "signed",
    "Վավերացնող մարմին": "ratified_by", "Վավերացման ամսաթիվ": "ratified",
    "Ուժի մեջ մտնելու ամսաթիվ": "in_force", "Ուժը կորցնելու ամսաթիվ": "lost_force",
    "Принявший орган": "enacted_by", "Дата принятия": "adopted", "Место принятия": "place",
    "Подписавший орган": "signed_by", "Дата подписания": "signed", "Дата вступления в силу": "in_force",
    "Adopting body": "enacted_by", "Adoption date": "adopted", "Signing date": "signed",
    "Entry into force date": "in_force", "Effective date": "in_force",
}
REL_TABS = {
    "Ընդհանուր կապեր": "related", "Дատական նախադեպեր": "precedents", "Դատական նախադեպեր": "precedents",
    "Պաշտոնական պարզաբանումներ": "clarifications", "Հակասահմանադրական կապեր": "unconstitutional",
}


def _t(el) -> str:
    return normalize(el.text_content()) if el is not None else ""


def _id(href: str | None) -> int | None:
    m = _ACT_HREF.search(href or "")
    return int(m.group(1)) if m else None


def parse_card(html: str, url: str, fetched_at: str) -> dict:
    root = lxml.html.fromstring(html)
    canonical = next((_id(h) for h in root.xpath("//a/@href") if "/print/act" in h), None)
    title = _t(next(iter(root.xpath("//div[contains(@class,'act-info__title')]")), None))

    info: dict[str, str] = {}
    for item in root.xpath("//div[contains(@class,'act-info__item')]"):
        label = _t(next(iter(item.xpath(".//div[contains(@class,'act-info__label')]")), None))
        value = _t(next(iter(item.xpath(".//div[contains(@class,'act-info__value')]")), None))
        if label:
            info[INFO_KEYS.get(label, label)] = value

    status_raw = info.get("status", "")
    valid_from = valid_to = None
    m = _INTERVAL.search(status_raw)
    if m:
        valid_from = iso(m.group(1))
        valid_to = iso(m.group(2))  # None for "մինչ օրս" (until now)
    status_word = _INTERVAL.sub("", status_raw).strip()

    primary = root.xpath("//a[contains(@class,'act-changes-primary')]/@href")
    base_id = _id(primary[0]) if primary else None

    nested_labels = [_t(x) for x in root.xpath("//div[contains(@class,'nested-tab ')]")]
    nested = root.xpath("//div[contains(@class,'nested-tab-container')]")
    groups = dict(zip(nested_labels, nested))

    editions, amends = [], []
    hist = next((groups[k] for k in ("Փոփոխման պատմություն", "История изменений", "Change history") if k in groups), None)
    if hist is not None:
        for couple in hist.xpath(".//div[contains(@class,'act-changes-history__couple')][not(contains(@class,'compare'))]"):
            items = couple.xpath("./div[contains(@class,'act-changes-history__item')]")
            if not items:
                continue
            ch = items[0].xpath(".//a")
            inc = items[1].xpath(".//a") if len(items) > 1 else []
            label = _t(items[0])
            editions.append({
                "date": iso(label),
                "changing_act_id": _id(ch[0].get("href")) if ch else None,
                "changing_act": label or None,
                "consolidated_id": _id(inc[0].get("href")) if inc else None,
                "consolidated_available": bool(inc),
                "current": "current-act" in (couple.get("class") or ""),
            })
    amended = next((groups[k] for k in ("Փոփոխվող ակտ", "Изменяемый акт", "Amended act") if k in groups), None)
    if amended is not None:
        amends = sorted({i for i in (_id(a.get("href")) for a in amended.xpath(".//a")) if i})

    relations = {"amended_by": sorted({e["changing_act_id"] for e in editions if e["changing_act_id"]}), "amends": amends,
                 "related": [], "precedents": [], "clarifications": [], "unconstitutional": []}
    for label, el in groups.items():
        key = REL_TABS.get(label)
        if key:
            relations[key] = sorted({i for i in (_id(a.get("href")) for a in el.xpath(".//a")) if i})

    translations = {}
    for a in root.xpath("//div[contains(@class,'lang-links')]//a"):
        aid = _id(a.get("href"))
        flag = " ".join(a.xpath(".//img/@alt")).lower()
        lg = "en" if "english" in flag else "ru" if ("рус" in flag or "russian" in flag) else "hy" if ("հայ" in flag or "armenian" in flag) else None
        if aid and lg:
            translations[lg] = aid

    # Cut the act text out of the raw page by position: its markup is often broken, and a DOM
    # query on the whole page can lose text that the parser moved outside the main block.
    start = html.find('<div class="act-block act-block_main">')
    end = html.find('id="act_sidebar"', start)
    body_html = html[start:end] if start >= 0 else ""
    if body_html:
        body_html = body_html[: body_html.rfind("<")]  # drop the partial tag before the sidebar id
    lines = html_to_lines(body_html)
    res = parse_lines(lines)

    lang = "hy"
    lm = re.search(r"arlis\.am/(hy|ru|en)/", url)
    page_lang = lm.group(1) if lm else "hy"
    # the document language: Cyrillic / Latin title -> ru / en
    if re.search(r"[А-Яа-яЁё]", title):
        lang = "ru"
    elif re.search(r"[A-Za-z]", title) and not re.search(r"[Ա-Ֆա-ֆ]", title):
        lang = "en"
    kind, official_pub = doc_kind(info.get("doc_type"))
    uid = canonical
    # B2: the header of the source file (contents, spaced capitals, adoption line) is not text
    preamble, removed = clean_preamble(res.preamble, title, res.structure)
    header = [x["text"] for x in removed]
    act = {
        "arlis_id": uid,
        "lang": lang,
        "original_id": translations.get("hy", uid) if lang != "hy" else uid,
        "translations": {k: v for k, v in translations.items() if v != uid},
        "translation_official": None,
        "number": info.get("number", ""),
        "type": TYPE.get(info.get("type", ""), "other"),
        "type_raw": info.get("type"),
        "title": title,
        "status": STATUS.get(status_word, "unknown"),
        "status_raw": status_raw or None,
        "edition_valid": {"from": valid_from, "to": valid_to},
        "dates": {k: iso(info.get(k)) for k in ("adopted", "signed", "ratified", "in_force", "lost_force")},
        "doc_kind": kind,
        "official_publication": official_pub,
        "base_id": base_id or uid,
        "latest_in_source": bool(m and not valid_to),
        "organs": {k: info.get(k) for k in ("enacted_by", "signed_by", "ratified_by", "place")},
        "publication": info.get("source"),
        "special_note": None,
        "source_url": f"{BASE}/{page_lang}/acts/{uid}",
        "pdf_url": f"https://pdf.arlis.am/{uid}",
        "files": [{"url": BASE + h, "title": None} for h in root.xpath("//*[@id='act_body']//a/@href") if h.startswith("/acts/files/")][:50],
        "data_source": "arlis.am",
        "fetched_at": fetched_at,
        "preamble": preamble,
        "source_header": header,
        "structure": res.structure,
        "parts": res.parts,
        "annexes": res.annexes,
        "editions": editions,
        "relations": relations,
        "_has_body": bool(lines),
    }
    return act, res


def fetch_and_store(client: PoliteClient, url: str, refresh: bool = False, refresh_misses: bool = False) -> dict | None:
    resp = client.get(url, refresh=refresh)
    if refresh_misses and resp.from_cache and (resp.status_code != 200 or "act-info__wrap" not in resp.text):
        # an id that was empty when cached may hold a document by now
        resp = client.get(url, refresh=True)
    if resp.status_code != 200 or "act-info__wrap" not in resp.text:
        return None
    act, res = parse_card(resp.text, url, resp.fetched_at)
    if not act["arlis_id"]:
        return None
    issues = check_act(act, res)
    for a in iter_articles(act["structure"]):
        a.pop("_raw", None)
    act.pop("_has_body", None)
    act["parse_issues"] = issues
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{act['arlis_id']}.json").write_text(json.dumps(act, ensure_ascii=False, separators=(",", ":")), "utf-8")
    return act


def fetch_latest(client: PoliteClient, base_id: int, translations: bool = True, refresh: bool = False) -> list[dict]:
    out = []
    act = fetch_and_store(client, f"{BASE}/hy/acts/{base_id}/latest", refresh)
    if not act:
        print(f"  {base_id}: not found", flush=True)
        return out
    out.append(act)
    n = sum(1 for _ in iter_articles(act["structure"]))
    print(f"  {base_id} -> {act['arlis_id']} {act['title'][:60]} | articles {n} | valid {act['edition_valid']} | issues {len(act['parse_issues'])}", flush=True)
    if translations:
        for lg, tid in act["translations"].items():
            t = fetch_and_store(client, f"{BASE}/{lg}/acts/{tid}", refresh)
            if t:
                t["base_id"] = act["base_id"]
                out.append(t)
                print(f"     {lg}: {tid} articles {sum(1 for _ in iter_articles(t['structure']))} issues {len(t['parse_issues'])}", flush=True)
    return out


def read_public_set() -> list[int]:
    ids = []
    for line in (ROOT / "scripts" / "public_set.txt").read_text("utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            ids.append(int(line.split()[0]))
    return ids


def crawl_new(client: PoliteClient, start: int, stop: int, refresh: bool) -> None:
    found = 0
    for uid in range(start, stop + 1):
        act = fetch_and_store(client, f"{BASE}/hy/acts/{uid}", refresh)
        if act:
            found += 1
        if uid % 100 == 0:
            print(f"  id {uid}: {found} documents so far", flush=True)


def crawl_forward(client: PoliteClient, start: int, max_ids: int = 4000, gap: int = 400,
                  progress=None) -> dict:
    """Daily update (step 15, stage 5): ids from `start` on, until `gap` empty ids in a row or
    `max_ids` ids. New documents, new consolidated editions and new translations all get new ids,
    so this is how the base learns of them. Returns what was found and where to start next time."""
    found: list[int] = []
    last_found = start - 1
    misses = 0
    uid = start
    while uid < start + max_ids and misses < gap:
        act = fetch_and_store(client, f"{BASE}/hy/acts/{uid}", refresh_misses=True)
        if act:
            found.append(act["arlis_id"])
            last_found = uid
            misses = 0
        else:
            misses += 1
        uid += 1
        if progress and (uid - start) % 200 == 0:
            progress(uid, last_found)  # an interrupted run goes on from here
    return {"start": start, "checked_to": uid - 1, "last_found": last_found, "found": found,
            "stopped": "gap" if misses >= gap else "limit"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ids", nargs="*", type=int)
    ap.add_argument("--public-set", action="store_true")
    ap.add_argument("--new-since-dump", action="store_true")
    ap.add_argument("--max", type=int, help="last id to crawl with --new-since-dump")
    ap.add_argument("--no-translations", action="store_true")
    ap.add_argument("--refresh", action="store_true")
    args = ap.parse_args()

    client = PoliteClient()
    ids = list(args.ids or [])
    if args.public_set:
        ids += read_public_set()
    for base in ids:
        fetch_latest(client, base, translations=not args.no_translations, refresh=args.refresh)
    if args.new_since_dump:
        crawl_new(client, DUMP_MAX_ID + 1, args.max or 240000, args.refresh)
    print(f"requests sent: {client.network_requests}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
