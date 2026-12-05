"""Polite HTTP client shared by all data-collection scripts (CLAUDE.md rule 3).

- At most one request per second per domain (shared across threads).
- Everything downloaded is cached under data/raw/http_cache/ and never fetched twice.
- robots.txt is honoured.
- Retries with exponential backoff on network errors, 429 and 5xx.
- User-Agent comes from SCRAPER_USER_AGENT (env or .env.local) and must contain a contact.

Usage from another script (run from the repo root):

    from scripts.common.http import PoliteClient
    client = PoliteClient()
    resp = client.get("https://www.arlis.am/hy/acts/110888")
    resp.text, resp.status_code, resp.from_cache

Self-test (no internet needed):  python scripts/common/http.py --selftest
"""

from __future__ import annotations

import os
import sys

if __name__ == "__main__":
    # This file is named http.py: when run directly its folder lands first on sys.path
    # and would shadow the standard library "http" package. Drop it before importing.
    _here = os.path.dirname(os.path.abspath(__file__))
    sys.path[:] = [p for p in sys.path if os.path.abspath(p or ".") != _here]

import hashlib
import json
import logging
import random
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import requests

log = logging.getLogger("scripts.http")

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CACHE_DIR = REPO_ROOT / "data" / "raw" / "http_cache"
RETRY_STATUSES = {429, 500, 502, 503, 504}


def _load_env_local() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    load_dotenv(REPO_ROOT / ".env.local", override=False)


def default_user_agent() -> str:
    _load_env_local()
    ua = os.environ.get("SCRAPER_USER_AGENT", "").strip()
    if not ua:
        raise RuntimeError(
            "SCRAPER_USER_AGENT is not set. Put it in .env.local, with a contact, e.g. "
            '"ra-legal-prototype/0.1 (+mailto:you@example.com)".'
        )
    return ua


class RobotsDisallowed(Exception):
    pass


@dataclass
class CachedResponse:
    url: str
    status_code: int
    headers: dict[str, str]
    content: bytes
    from_cache: bool
    fetched_at: str
    encoding: str | None = None

    @property
    def text(self) -> str:
        return self.content.decode(self.encoding or "utf-8", errors="replace")

    def json(self):
        return json.loads(self.text)

    @property
    def ok(self) -> bool:
        return 200 <= self.status_code < 400


@dataclass
class _DomainState:
    lock: threading.Lock = field(default_factory=threading.Lock)
    last_request: float = 0.0
    robots: RobotFileParser | None = None
    robots_loaded: bool = False


class PoliteClient:
    def __init__(
        self,
        user_agent: str | None = None,
        cache_dir: Path | str = DEFAULT_CACHE_DIR,
        min_interval: float = 1.0,
        max_retries: int = 4,
        backoff: float = 2.0,
        timeout: float = 60.0,
        respect_robots: bool = True,
    ) -> None:
        self.user_agent = user_agent or default_user_agent()
        self.cache_dir = Path(cache_dir)
        self.min_interval = min_interval
        self.max_retries = max_retries
        self.backoff = backoff
        self.timeout = timeout
        self.respect_robots = respect_robots
        self._session = requests.Session()
        self._session.headers["User-Agent"] = self.user_agent
        self._domains: dict[str, _DomainState] = {}
        self._domains_lock = threading.Lock()
        self.network_requests = 0  # real requests sent, robots.txt included

    # ---- public API -------------------------------------------------------

    def get(
        self,
        url: str,
        params: Mapping[str, str] | None = None,
        headers: Mapping[str, str] | None = None,
        refresh: bool = False,
    ) -> CachedResponse:
        """GET with cache. `refresh=True` re-downloads (for update jobs, not bulk loads)."""
        if params:
            url = requests.Request("GET", url, params=params).prepare().url or url
        key = hashlib.sha256(url.encode()).hexdigest()
        body_path, meta_path = self._cache_paths(url, key)

        if not refresh and meta_path.exists() and body_path.exists():
            meta = json.loads(meta_path.read_text("utf-8"))
            return CachedResponse(
                url=url,
                status_code=meta["status_code"],
                headers=meta["headers"],
                content=body_path.read_bytes(),
                from_cache=True,
                fetched_at=meta["fetched_at"],
                encoding=meta.get("encoding"),
            )

        if self.respect_robots and not self._allowed(url):
            raise RobotsDisallowed(url)

        resp = self._fetch_with_retries(url, headers)
        fetched_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        result = CachedResponse(
            url=url,
            status_code=resp.status_code,
            headers=dict(resp.headers),
            content=resp.content,
            from_cache=False,
            fetched_at=fetched_at,
            encoding=resp.encoding,
        )
        # Cache successes and definitive "not found"s; other errors are retried next run.
        if resp.ok or resp.status_code in (404, 410):
            body_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = body_path.with_suffix(".tmp")
            tmp.write_bytes(resp.content)
            tmp.replace(body_path)
            meta_path.write_text(
                json.dumps(
                    {
                        "url": url,
                        "status_code": resp.status_code,
                        "headers": dict(resp.headers),
                        "encoding": resp.encoding,
                        "fetched_at": fetched_at,
                    },
                    ensure_ascii=False,
                    indent=1,
                ),
                "utf-8",
            )
        return result

    def post(self, url: str, data: Mapping[str, str], refresh: bool = False) -> CachedResponse:
        """POST a form with the same politeness and cache (key: URL and body). For search APIs
        that take no GET (ips.pravo.gov.ru); not for anything that changes state."""
        body = requests.Request("POST", url, data=data).prepare().body or ""
        body = body if isinstance(body, str) else body.decode()
        key = hashlib.sha256(f"POST {url}\n{body}".encode()).hexdigest()
        body_path, meta_path = self._cache_paths(url, key)
        if not refresh and meta_path.exists() and body_path.exists():
            meta = json.loads(meta_path.read_text("utf-8"))
            return CachedResponse(url=url, status_code=meta["status_code"], headers=meta["headers"],
                                  content=body_path.read_bytes(), from_cache=True,
                                  fetched_at=meta["fetched_at"], encoding=meta.get("encoding"))
        if self.respect_robots and not self._allowed(url):
            raise RobotsDisallowed(url)
        state = self._domain(url)
        attempt = 0
        while True:
            with state.lock:
                self._throttle(state)
                self.network_requests += 1
                try:
                    resp, error = self._session.post(url, data=data, timeout=self.timeout), None
                except requests.RequestException as exc:
                    resp, error = None, exc
            if not (error is not None or resp.status_code in RETRY_STATUSES) or attempt >= self.max_retries:
                if resp is None:
                    raise error  # type: ignore[misc]
                break
            time.sleep(self.backoff * (2**attempt) + random.uniform(0, 0.5))
            attempt += 1
        fetched_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        if resp.ok:
            body_path.parent.mkdir(parents=True, exist_ok=True)
            body_path.write_bytes(resp.content)
            meta_path.write_text(json.dumps({"url": url, "body": body, "status_code": resp.status_code,
                                             "headers": dict(resp.headers), "encoding": resp.encoding,
                                             "fetched_at": fetched_at}, ensure_ascii=False, indent=1), "utf-8")
        return CachedResponse(url=url, status_code=resp.status_code, headers=dict(resp.headers),
                              content=resp.content, from_cache=False, fetched_at=fetched_at, encoding=resp.encoding)

    # ---- internals --------------------------------------------------------

    def _cache_paths(self, url: str, key: str) -> tuple[Path, Path]:
        host = urlsplit(url).netloc.replace(":", "_") or "_"
        base = self.cache_dir / host / key[:2] / key
        return base.with_suffix(".body"), base.with_suffix(".json")

    def _domain(self, url: str) -> _DomainState:
        netloc = urlsplit(url).netloc
        with self._domains_lock:
            return self._domains.setdefault(netloc, _DomainState())

    def _throttle(self, state: _DomainState) -> None:
        """Call with state.lock held. Sleeps until min_interval has passed."""
        wait = state.last_request + self.min_interval - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        state.last_request = time.monotonic()

    def _allowed(self, url: str) -> bool:
        state = self._domain(url)
        with state.lock:
            if not state.robots_loaded:
                parts = urlsplit(url)
                robots_url = f"{parts.scheme}://{parts.netloc}/robots.txt"
                self._throttle(state)
                self.network_requests += 1
                parser = RobotFileParser(robots_url)
                try:
                    r = self._session.get(robots_url, timeout=self.timeout)
                    if r.status_code in (401, 403):
                        parser.disallow_all = True
                    elif r.ok:
                        parser.parse(r.text.splitlines())
                    else:  # 404 etc.: no rules
                        parser.allow_all = True
                except requests.RequestException as exc:
                    log.warning("robots.txt unavailable for %s (%s); assuming allowed", parts.netloc, exc)
                    parser.allow_all = True
                state.robots = parser
                state.robots_loaded = True
        assert state.robots is not None
        return state.robots.can_fetch(self.user_agent, url)

    def _fetch_with_retries(self, url: str, headers: Mapping[str, str] | None) -> requests.Response:
        state = self._domain(url)
        attempt = 0
        while True:
            with state.lock:
                self._throttle(state)
                self.network_requests += 1
                try:
                    resp = self._session.get(url, headers=headers, timeout=self.timeout)
                    error: Exception | None = None
                except requests.RequestException as exc:
                    resp, error = None, exc

            retryable = error is not None or (resp is not None and resp.status_code in RETRY_STATUSES)
            if not retryable or attempt >= self.max_retries:
                if resp is None:
                    raise error  # type: ignore[misc]
                return resp

            delay = self.backoff * (2**attempt) + random.uniform(0, 0.5)
            if resp is not None and resp.headers.get("Retry-After", "").isdigit():
                delay = max(delay, float(resp.headers["Retry-After"]))
            log.warning("retry %d for %s in %.1fs (%s)", attempt + 1, url, delay, error or resp.status_code)
            time.sleep(delay)
            attempt += 1


# ---- self-test ----------------------------------------------------------------


def _selftest() -> int:
    import tempfile
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    hits: list[str] = []
    flaky = {"remaining": 1}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            hits.append(self.path)
            if self.path == "/robots.txt":
                body, code = b"User-agent: *\nDisallow: /private/\n", 200
            elif self.path == "/flaky":
                if flaky["remaining"] > 0:
                    flaky["remaining"] -= 1
                    body, code = b"busy", 503
                else:
                    body, code = b"ok after retry", 200
            elif self.path == "/missing":
                body, code = b"no", 404
            else:
                body, code = f"page {self.path}".encode(), 200
            self.send_response(code)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    failures: list[str] = []

    def check(cond: bool, name: str) -> None:
        print(("  ok   " if cond else "  FAIL ") + name)
        if not cond:
            failures.append(name)

    with tempfile.TemporaryDirectory() as tmp:
        client = PoliteClient(user_agent="selftest/1.0 (+mailto:test@example.invalid)",
                              cache_dir=tmp, backoff=0.2)

        print("rate limit (robots.txt + 3 pages on one host -> >= 3 s):")
        t0 = time.monotonic()
        for i in range(3):
            client.get(f"{base}/a{i}")
        elapsed = time.monotonic() - t0
        check(elapsed >= 3.0 - 0.05, f"elapsed {elapsed:.2f}s")

        print("cache:")
        before = len(hits)
        r = client.get(f"{base}/a0")
        check(r.from_cache and r.text == "page /a0", "second request served from cache")
        check(len(hits) == before, "no network hit for cached URL")
        fresh = PoliteClient(user_agent=client.user_agent, cache_dir=tmp, respect_robots=False)
        check(fresh.get(f"{base}/a1").from_cache, "cache survives a new client (on disk)")
        r = client.get(f"{base}/a0", refresh=True)
        check(not r.from_cache, "refresh=True re-downloads")

        print("robots.txt:")
        try:
            client.get(f"{base}/private/x")
            check(False, "disallowed path refused")
        except RobotsDisallowed:
            check(True, "disallowed path refused")
        check(hits.count("/robots.txt") == 1, "robots.txt fetched once")

        print("retries:")
        r = client.get(f"{base}/flaky")
        check(r.status_code == 200 and r.text == "ok after retry", "503 retried then succeeded")
        r = client.get(f"{base}/missing")
        check(r.status_code == 404, "404 returned without retry")
        check(hits.count("/missing") == 1, "404 not retried")

        print("user-agent required:")
        saved = os.environ.pop("SCRAPER_USER_AGENT", None)
        try:
            import unittest.mock as mock
            with mock.patch(f"{__name__}._load_env_local"):
                PoliteClient(cache_dir=tmp)
            check(False, "missing SCRAPER_USER_AGENT raises")
        except RuntimeError:
            check(True, "missing SCRAPER_USER_AGENT raises")
        finally:
            if saved is not None:
                os.environ["SCRAPER_USER_AGENT"] = saved

    server.shutdown()
    print("\nselftest " + ("FAILED: " + ", ".join(failures) if failures else "passed"))
    return 1 if failures else 0


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--selftest", action="store_true", help="check rate limit, cache, robots and retries locally")
    ap.add_argument("url", nargs="?", help="fetch one URL through the client and print a summary")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if args.selftest:
        sys.exit(_selftest())
    if args.url:
        resp = PoliteClient().get(args.url)
        print(resp.status_code, "cache" if resp.from_cache else "network", len(resp.content), "bytes")
        sys.exit(0)
    ap.print_help()
