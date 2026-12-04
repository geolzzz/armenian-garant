"""Decisions of the Constitutional Court of Armenia (concourt.am).

The list of decisions is paged by year: https://www.concourt.am/decisions/cc-decision/?year=Y&page=N.
Each row holds the publication date, the adoption date with the number (ՍԴՈ-1851), the title
and a link to the PDF. No robots.txt on the site (404).

    python3 -m scripts.practice.concourt fetch     # list pages + PDFs (cached, 1 req/s)
    python3 -m scripts.practice.concourt parse     # -> data/processed/practice/concourt/
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.common.http import PoliteClient

from .armscii import to_unicode
from .cassation import cached, paragraphs, pdf_text

BASE = "https://www.concourt.am"
LIST = BASE + "/decisions/cc-decision/?year={year}&page={page}"
REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "processed" / "practice" / "concourt"
MONTHS = {
    "հունվարի": 1, "փետրվարի": 2, "մարտի": 3, "ապրիլի": 4, "մայիսի": 5, "հունիսի": 6,
    "հուլիսի": 7, "օգոստոսի": 8, "սեպտեմբերի": 9, "հոկտեմբերի": 10, "նոյեմբերի": 11, "դեկտեմբերի": 12,
}


def hy_date(s: str) -> str | None:
    m = re.search(r"(\d{1,2})\s+([^\s\d]+)\s+(\d{4})", s)
    if not m or m.group(2) not in MONTHS:
        return None
    return f"{m.group(3)}-{MONTHS[m.group(2)]:02d}-{int(m.group(1)):02d}"


def parse_list(page: str) -> list[dict]:
    rows = []
    for body in re.findall(
        r'<div class="decisionsListBody[^"]*">(.*?)</a>', re.sub(r"\s+", " ", page)
    ):
        cells = re.findall(r"<div>(.*?)</div>", body)
        pdf = re.search(r'href="(/decision/decisions/[^"]+)"', body)
        if len(cells) < 3 or not pdf:
            continue
        clean = [html.unescape(re.sub(r"<[^>]+>", " ", c)).strip() for c in cells]
        num = re.search(r"ՍԴ[ՈԱ]*Ո?\s*-\s*(\d+)", clean[1])
        rows.append(
            {
                "published": hy_date(clean[0]),
                "date": hy_date(clean[1]),
                "number": re.sub(r"\s+", "", num.group(0)) if num else None,
                "title": re.sub(r"\s+", " ", re.sub(r"[\ue000-\uf8ff]", "", clean[2])),
                "pdf": BASE + quote(html.unescape(pdf.group(1)), safe="/"),
            }
        )
    return rows


def list_all(client: PoliteClient, network: bool = True) -> list[dict]:
    out, seen = [], set()
    for year in range(1996, 2027):
        for page in range(1, 40):
            url = LIST.format(year=year, page=page)
            r = client.get(url) if network else cached(client, url)
            if r is None or not r.ok:
                break
            rows = [x for x in parse_list(r.text) if x["pdf"] not in seen]
            if not rows:
                break
            for x in rows:
                seen.add(x["pdf"])
                x["list_url"] = url
                out.append(x)
            if f"page={page + 1}" not in r.text:
                break
    return out


def fetch(_args) -> int:
    client = PoliteClient()
    rows = list_all(client)
    print(f"{len(rows)} decisions listed", flush=True)
    for i, x in enumerate(rows, 1):
        client.get(x["pdf"])
        if i % 100 == 0:
            print(f"{i}/{len(rows)} PDFs, {client.network_requests} requests", flush=True)
    print(f"done, {client.network_requests} network requests")
    return 0


def html_text(data: bytes) -> str:
    """Text of an old decision page: one line per paragraph, heading or line break."""
    t = data.decode("utf-8", "replace")
    t = re.sub(r"(?is)<(script|style|head)\b.*?</\1>", " ", t)
    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"(?i)<br\s*/?>|</?(p|h\d|div|tr|li|table)\b[^>]*>", "\n", t)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    return "\n".join(re.sub(r"[ \t]+", " ", ln).strip() for ln in t.split("\n"))


def parse(_args) -> int:
    client = PoliteClient()
    OUT.mkdir(parents=True, exist_ok=True)
    rows = list_all(client, network=False)
    n = empty = 0
    for x in rows:
        num = re.search(r"(\d+)$", x["number"] or "")
        key = num.group(1) if num else re.sub(r"\W", "", x["pdf"].rsplit("/", 1)[-1])
        r = cached(client, x["pdf"])
        is_html = x["pdf"].lower().endswith((".htm", ".html"))
        if r is None or not r.ok:
            text = ""
        elif is_html:  # decisions before 2007 are published as HTML pages
            text = to_unicode(html_text(r.content))
        else:
            text = to_unicode(pdf_text(r.content))
        paras = paragraphs(text, from_pdf=not is_html)
        empty += not paras
        doc = {
            "id": f"cc-{key}",
            "source": "concourt",
            "source_id": key,
            "court": "constitutional",
            "chamber": None,
            "kind": "decision",
            "case_number": x["number"],
            "date": x["date"],
            "published": x["published"],
            "title": x["title"],
            "parties": [],
            "tagged": [],
            "files": [x["pdf"]],
            "text_file": x["pdf"],
            "paragraphs": paras,
            "source_url": x["pdf"],
            "list_url": x["list_url"],
            "fetched_at": r.fetched_at if r is not None else None,
            "data_source": "concourt.am",
        }
        (OUT / f"{key}.json").write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
        n += 1
    print(f"parsed {n} decisions, {empty} without text -> {OUT}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["fetch", "parse"])
    args = ap.parse_args()
    return fetch(args) if args.cmd == "fetch" else parse(args)


if __name__ == "__main__":
    sys.exit(main())
