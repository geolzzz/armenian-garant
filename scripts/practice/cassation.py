"""Decisions of the Court of Cassation of Armenia (cassationcourt.am).

The court publishes every decision with a JSON endpoint that returns an HTML fragment:
    https://www.cassationcourt.am/api/precedent-single-decision/{any}/{id}
(the category in the path is ignored; ids are shared by all chambers). The fragment holds the
case number, the applicant as published, the date, the norms the court tagged and links to the
decision file (PDF, and DOC or a depersonalised DOCX). No robots.txt on the site (404).

    python3 -m scripts.practice.cassation fetch [--from 1] [--to 4400]   # metadata + files
    python3 -m scripts.practice.cassation parse                          # -> data/processed

Everything goes through common.http.PoliteClient: 1 request per second, cached under
data/raw/http_cache, never downloaded twice. Names of parties are kept as published in the
processed file (field "parties"), but nothing indexes them and the public set leaves them out
(CLAUDE.md, rule 5).
"""

from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import quote

from scripts.common.http import PoliteClient

from .armscii import to_unicode

BASE = "https://www.cassationcourt.am"
API = BASE + "/api/precedent-single-decision/civil-cases/{id}"
PAGE = BASE + "/precedent/precedent-single-decision/civil-cases/{id}"
REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "processed" / "practice" / "cassation"


def file_url(href: str) -> str:
    return BASE + quote(href, safe="/")


def parse_meta(content: str) -> dict:
    """Fields of the decision card: case number, parties, date, tagged norms, files."""
    c = re.sub(r"\s+", " ", content)
    rows: list[tuple[str, str]] = []
    for m in re.finditer(
        r'<div class="title">(.*?)</div>\s*<div>(.*?)</div>', c
    ):
        label = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip().rstrip(":")
        value = html.unescape(re.sub(r"<[^>]+>", " ", m.group(2))).strip()
        rows.append((label, re.sub(r"\s+", " ", value)))
    heads = [
        html.unescape(h).strip()
        for h in re.findall(r'<div class="moreDecisionHead"[^>]*>(.*?)</div>', c)
    ]
    files = [
        html.unescape(h)
        for h in re.findall(r'href="(/decision/uploads/[^"]+)"', c)
    ]
    meta: dict = {"case_number": None, "date": None, "parties": [], "tagged": [], "files": []}
    party: dict = {}
    for label, value in rows:
        if label.startswith("Գործի համար"):
            meta["case_number"] = value or None
        elif "ամսաթիվ" in label:
            d = re.match(r"(\d{2})\.(\d{2})\.(\d{4})", value)
            meta["date"] = f"{d.group(3)}-{d.group(2)}-{d.group(1)}" if d else None
        elif label in ("Անուն", "Ազգանուն", "Հայրանուն", "Անվանում"):
            party[label] = value
            if label in ("Հայրանուն", "Անվանում"):
                if any(party.values()):
                    meta["parties"].append(party)
                party = {}
        elif value.startswith("Հոդված") or "Հոդված" in value[:12]:
            arts = [a.strip() for a in re.split(r",\s*(?=Հոդված\s)", value) if a.strip()]
            meta["tagged"].append(
                {
                    "act": label,
                    "articles": [
                        {
                            "number": (re.match(r"Հոդված\s+([\d.]+?)\.?(?:\s|$)", a) or [None, None])[1],
                            "title": re.sub(r"^Հոդված\s+[\d.]+\.?\s*", "", a),
                        }
                        for a in arts
                    ],
                }
            )
    if party and any(party.values()):
        meta["parties"].append(party)
    meta["party_heads"] = heads
    seen = set()
    for f in files:
        if f not in seen:
            seen.add(f)
            meta["files"].append(f)
    return meta


def pick_file(files: list[str]) -> str | None:
    """DOCX first (Unicode, depersonalised), then PDF; old .doc files are not readable here."""
    for ext in (".docx", ".pdf"):
        for f in files:
            if f.lower().endswith(ext):
                return f
    return None


def fetch(args) -> int:
    client = PoliteClient()
    misses = 0
    found = 0
    for i in range(args.start, args.end + 1):
        r = client.get(API.format(id=i))
        try:
            data = r.json()
        except Exception:
            data = {}
        if data.get("status") != 200 or not data.get("content"):
            misses += 1
            if i > args.known and misses >= 60:
                print(f"stop at {i}: 60 empty ids in a row", flush=True)
                break
            continue
        misses = 0
        found += 1
        f = pick_file(parse_meta(data["content"])["files"])
        if f:
            client.get(file_url(f))
        if found % 50 == 0:
            print(f"{i}: {found} decisions, {client.network_requests} requests", flush=True)
    print(f"done: {found} decisions, {client.network_requests} network requests", flush=True)
    return 0


# ---- text -----------------------------------------------------------------


def docx_text(data: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".docx") as tmp:
        tmp.write(data)
        tmp.flush()
        with zipfile.ZipFile(tmp.name) as z:
            xml = z.read("word/document.xml").decode("utf-8")
    paras = []
    for p in re.findall(r"<w:p[ >].*?</w:p>", xml, flags=re.S):
        p = re.sub(r"<w:tab/>", " ", p)
        p = re.sub(r"<w:br/>", "\n", p)
        t = "".join(re.findall(r"<w:t(?: [^>]*)?>(.*?)</w:t>", p, flags=re.S))
        paras.append(html.unescape(t))
    return "\n".join(paras)


def pdf_text(data: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tmp:
        tmp.write(data)
        tmp.flush()
        out = subprocess.run(
            ["pdftotext", "-raw", "-enc", "UTF-8", tmp.name, "-"],
            capture_output=True,
            timeout=120,
        )
    return out.stdout.decode("utf-8", "replace")


END = re.compile(r"[։:.;!?»)]$|^\d+\.$")


# Glyphs the PDF text layer could not map, private-use symbols, zero-width marks, soft hyphens.
JUNK = re.compile(r"[\ufffd\ue000-\uf8ff\u200b-\u200f\u00ad\ufeff]")


def paragraphs(text: str, from_pdf: bool) -> list[str]:
    """Join wrapped PDF lines into paragraphs; DOCX paragraphs are already whole."""
    text = JUNK.sub("", text)
    lines = [ln.strip() for ln in text.replace("\f", "\n").split("\n")]
    out: list[str] = []
    if not from_pdf:
        return [re.sub(r"\s+", " ", ln) for ln in lines if ln]
    buf = ""
    for ln in lines:
        if not ln or re.fullmatch(r"\d{1,3}", ln):  # blank or a page number
            if buf and END.search(buf):
                out.append(buf)
                buf = ""
            continue
        starts_new = bool(re.match(r"^(\d+(\.\d+)*\.|[Ա-Ֆ]\)|\d+\))\s", ln))
        if buf and (END.search(buf) or starts_new):
            out.append(buf)
            buf = ln
        elif re.search(r"[ա-ֆ]-$", buf) and re.match(r"[ա-ֆ]", ln):
            buf = buf[:-1] + ln  # a word hyphenated at the line end: «չափանի-» + «շին»
        else:
            buf = f"{buf} {ln}".strip() if buf else ln
    if buf:
        out.append(buf)
    return [re.sub(r"\s+", " ", p) for p in out]


CHAMBER_BY_CODE = {"01": "criminal", "02": "civil", "04": "civil", "05": "administrative", "06": "criminal"}


def chamber(case_number: str | None, tagged: list[dict], text: str) -> str:
    head = text[:3000]
    if re.search(r"հակակոռուպցիոն", head, re.I):
        return "anticorruption"
    for name, key in (
        ("քրեական պալատ", "criminal"),
        ("քաղաքացիական և վարչական պալատ", "civil"),
        ("վարչական պալատ", "administrative"),
        ("քաղաքացիական պալատ", "civil"),
    ):
        if name in head.lower():
            return key
    m = re.search(r"/\d{4}/(\d{2})/", case_number or "")
    if m and m.group(1) in CHAMBER_BY_CODE:
        return CHAMBER_BY_CODE[m.group(1)]
    acts = " ".join(t["act"] for t in tagged)
    if "Քրեական" in acts:
        return "criminal"
    if "Վարչական" in acts:
        return "administrative"
    return "civil"


def kind_of(text: str) -> str:
    head = text[:1500]
    if re.search(r"Ո\s*Ր\s*Ո\s*Շ\s*ՈՒ\s*Մ", head):
        return "decision"
    if re.search(r"Ո\s*Ր\s*Ո\s*Շ\s*ՈՒ\s*Մ|ՈՐՈՇՈՒՄ", head):
        return "decision"
    return "decision"


def parse(args) -> int:
    client = PoliteClient()
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    no_text = 0
    for meta_path in sorted((client.cache_dir / "www.cassationcourt.am").glob("*/*.json")):
        info = json.loads(meta_path.read_text("utf-8"))
        m = re.match(re.escape(API.format(id="")) + r"(\d+)$", info["url"])
        if not m or info["status_code"] != 200:
            continue
        i = int(m.group(1))
        try:
            data = json.loads(meta_path.with_suffix(".body").read_bytes())
        except Exception:
            continue
        if data.get("status") != 200 or not data.get("content"):
            continue
        meta = parse_meta(data["content"])
        f = pick_file(meta["files"])
        text, src = "", None
        if f:
            r = client.get(file_url(f)) if args.network else cached(client, file_url(f))
            if r is not None and r.ok:
                src = file_url(f)
                raw = docx_text(r.content) if f.lower().endswith(".docx") else pdf_text(r.content)
                text = to_unicode(raw)
        paras = paragraphs(text, from_pdf=bool(f and f.lower().endswith(".pdf")))
        if not paras:
            no_text += 1
        doc = {
            "id": f"cass-{i}",
            "source": "cassation",
            "source_id": i,
            "court": "cassation",
            "chamber": chamber(meta["case_number"], meta["tagged"], text),
            "kind": kind_of(text),
            "case_number": meta["case_number"],
            "date": meta["date"],
            "parties": meta["parties"],
            "tagged": meta["tagged"],
            "files": [file_url(x) for x in meta["files"]],
            "text_file": src,
            "paragraphs": paras,
            "source_url": PAGE.format(id=i),
            "api_url": API.format(id=i),
            "fetched_at": info["fetched_at"],
            "data_source": "cassationcourt.am",
        }
        (OUT / f"{i}.json").write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
        n += 1
    print(f"parsed {n} decisions, {no_text} without text -> {OUT}")
    return 0


def cached(client: PoliteClient, url: str):
    """The cached response for a URL, or None (parse never goes to the network by default)."""
    import hashlib

    key = hashlib.sha256(url.encode()).hexdigest()
    body, meta = client._cache_paths(url, key)
    if not (body.exists() and meta.exists()):
        return None
    return client.get(url)


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch")
    f.add_argument("--from", dest="start", type=int, default=1)
    f.add_argument("--to", dest="end", type=int, default=6000)
    f.add_argument("--known", type=int, default=4245, help="highest id known to exist")
    p = sub.add_parser("parse")
    p.add_argument("--network", action="store_true", help="download files missing from cache")
    args = ap.parse_args()
    return fetch(args) if args.cmd == "fetch" else parse(args)


if __name__ == "__main__":
    sys.exit(main())
