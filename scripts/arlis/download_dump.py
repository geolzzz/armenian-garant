"""Download the ARLIS open-data dump (data.opendata.am, dataset "arlis-db") into data/raw/arlis_dump/.

- Resumes partial downloads (HTTP Range).
- Integrity: size must match the server's Content-Length, the ETag/size is recorded in
  manifest.json, and the .xz stream is fully test-decoded (`xz -t` equivalent) once.
- Already complete and verified files are not downloaded again.

    python scripts/arlis/download_dump.py            # metadata + full dump
    python scripts/arlis/download_dump.py --metadata-only
"""

from __future__ import annotations

import argparse
import json
import lzma
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from scripts.common.http import default_user_agent  # noqa: E402

DUMP_DIR = ROOT / "data" / "raw" / "arlis_dump"
MANIFEST = DUMP_DIR / "manifest.json"

FILES = {
    "arlis_docs_metadata.jsonl.xz": "https://data.opendata.am/dataset/672b9642-ab33-4098-8acc-c6c9e79c039f"
    "/resource/f9217c10-8197-4ec1-b57d-439f4e943b1f/download/arlis_docs_metadata.jsonl.xz",
    "arlis_docs.jsonl.xz": "https://opendataam.sfo3.cdn.digitaloceanspaces.com/arlis/arlis_docs.jsonl.xz",
}
CHUNK = 1 << 20


def load_manifest() -> dict:
    return json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {}


def save_manifest(m: dict) -> None:
    MANIFEST.write_text(json.dumps(m, indent=2, ensure_ascii=False), "utf-8")


def remote_info(session: requests.Session, url: str) -> tuple[int, str, str]:
    r = session.get(url, headers={"Range": "bytes=0-0"}, timeout=60, allow_redirects=True)
    r.raise_for_status()
    total = int(r.headers["Content-Range"].rsplit("/", 1)[1])
    return total, r.headers.get("ETag", ""), r.headers.get("Last-Modified", "")


def download(session: requests.Session, url: str, dest: Path, total: int) -> None:
    part = dest.with_suffix(dest.suffix + ".part")
    have = part.stat().st_size if part.exists() else 0
    if have > total:
        part.unlink()
        have = 0
    retries = 0
    while have < total:
        try:
            with session.get(url, headers={"Range": f"bytes={have}-"}, stream=True, timeout=120) as r:
                if r.status_code not in (200, 206):
                    r.raise_for_status()
                if r.status_code == 200 and have:  # server ignored Range
                    have = 0
                with part.open("ab" if have else "wb") as f:
                    last = time.monotonic()
                    for chunk in r.iter_content(CHUNK):
                        f.write(chunk)
                        have += len(chunk)
                        if time.monotonic() - last > 10:
                            print(f"  {dest.name}: {have / total:6.1%} ({have >> 20} / {total >> 20} MiB)", flush=True)
                            last = time.monotonic()
            retries = 0
        except (requests.RequestException, OSError) as exc:
            retries += 1
            if retries > 8:
                raise
            wait = min(60, 2**retries)
            print(f"  interrupted at {have} bytes ({exc}); resuming in {wait}s", flush=True)
            time.sleep(wait)
            have = part.stat().st_size
    if part.stat().st_size != total:
        raise RuntimeError(f"{dest.name}: size {part.stat().st_size} != expected {total}")
    part.replace(dest)


def verify_xz(path: Path) -> None:
    print(f"  verifying {path.name} (full xz decode)...", flush=True)
    with lzma.open(path) as f:
        while f.read(16 * CHUNK):
            pass


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--metadata-only", action="store_true")
    args = ap.parse_args()

    DUMP_DIR.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers["User-Agent"] = default_user_agent()
    manifest = load_manifest()

    names = ["arlis_docs_metadata.jsonl.xz"] + ([] if args.metadata_only else ["arlis_docs.jsonl.xz"])
    for name in names:
        url, dest = FILES[name], DUMP_DIR / name
        total, etag, modified = remote_info(session, url)
        entry = manifest.get(name, {})
        if dest.exists() and entry.get("verified") and entry.get("size") == total and entry.get("etag") == etag:
            print(f"{name}: up to date ({total} bytes)")
            continue
        if dest.exists() and dest.stat().st_size != total:
            dest.unlink()  # remote changed: start over
        if not dest.exists():
            print(f"{name}: downloading {total >> 20} MiB")
            download(session, url, dest, total)
        verify_xz(dest)
        manifest[name] = {
            "url": url,
            "size": total,
            "etag": etag,
            "last_modified": modified,
            "verified": True,
            "downloaded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        save_manifest(manifest)
        print(f"{name}: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
