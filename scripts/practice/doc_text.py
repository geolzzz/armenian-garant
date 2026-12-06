"""Text of Cassation Court decisions from the old .doc file (fix-review-01, B5).

For about 500 decisions the PDF gives no text (a font without a Unicode map) and there is no
.docx; the card also has a .doc. That file is read here with LibreOffice (headless convert to
UTF-8 text). Only decisions with less than 200 characters of text are touched; the .doc is
downloaded through the polite client (cached in data/raw/http_cache, 1 request a second).

Afterwards run, in this order:
    python3 -m scripts.practice.link_norms
    python3 -m scripts.practice.chambers
    python3 -m scripts.practice.topics
    python3 -m scripts.practice.build_public

Usage: python3 -m scripts.practice.doc_text [--limit N] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

from scripts.common.http import PoliteClient

from .armscii import to_unicode
from .cassation import kind_of, paragraphs

REPO = Path(__file__).resolve().parents[2]
CASS = REPO / "data" / "processed" / "practice" / "cassation"
MIN_TEXT = 200


def text_len(d: dict) -> int:
    """Letters of the decision's text: a PDF with a broken font gives only dots and boxes
    ("․ ․ ■■■1 ■■■2"), which a length in characters would take for text."""
    return sum(1 for p in d.get("paragraphs") or [] for c in p if c.isalpha())


def convert(blobs: dict[str, bytes]) -> dict[str, str]:
    """{name: .doc bytes} -> {name: text}, one LibreOffice run for the whole batch."""
    out: dict[str, str] = {}
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        for name, data in blobs.items():
            (t / f"{name}.doc").write_bytes(data)
        subprocess.run(
            ["soffice", "--headless", f"-env:UserInstallation=file://{t}/profile",
             "--convert-to", "txt:Text (encoded):UTF8", "--outdir", str(t), *[str(t / f"{n}.doc") for n in blobs]],
            capture_output=True, timeout=60 + 20 * len(blobs))
        for name in blobs:
            p = t / f"{name}.txt"
            if p.exists():
                out[name] = p.read_text("utf-8", errors="replace").lstrip("﻿")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    todo = []
    for p in sorted(CASS.glob("*.json"), key=lambda p: int(p.stem)):
        d = json.loads(p.read_text("utf-8"))
        doc = next((f for f in d.get("files") or [] if f.lower().endswith(".doc")), None)
        if doc and text_len(d) < MIN_TEXT:
            todo.append((p, d, doc))
    if args.limit:
        todo = todo[: args.limit]
    print(f"decisions without readable text and with a .doc: {len(todo)}", flush=True)
    client = PoliteClient()
    got = failed = 0
    for k in range(0, len(todo), 25):
        chunk = todo[k: k + 25]
        blobs = {}
        for p, d, doc in chunk:
            r = client.get(doc)
            if r is not None and r.ok and r.content[:4] == b"\xd0\xcf\x11\xe0":
                blobs[p.stem] = r.content
        texts = convert(blobs) if blobs else {}
        for p, d, doc in chunk:
            text = to_unicode(texts.get(p.stem, ""))
            paras = paragraphs(text, from_pdf=False)
            if sum(1 for x in paras for c in x if c.isalpha()) < MIN_TEXT:
                failed += 1
                continue
            got += 1
            d["paragraphs"], d["text_file"], d["kind"] = paras, doc, kind_of(text)
            if not args.dry_run:
                p.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")
        print(f"[{min(k + 25, len(todo))}/{len(todo)}] text {got}, still none {failed}, "
              f"{client.network_requests} requests", flush=True)
    print(f"done: text from .doc {got}, unreadable {failed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
