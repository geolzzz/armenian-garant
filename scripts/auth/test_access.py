"""Access tests for accounts (step 15, stage 4) against a running server.

    python3 scripts/auth/test_access.py --server http://localhost:3150

The server needs DATABASE_URL and AUTH_DEV_LINKS=1 (plus AUTH_INSECURE_COOKIE=1 for plain http with
`next start`). Test accounts (*@test.invalid) are created with `npm run user` and removed at the end.
Checks: a login link works once; the store is per account (another account and an anonymous
request see nothing of it); writes need the site's Origin; the first login merges the browser's
stores once; editors' pages and APIs are closed to plain users; logout ends the session.
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FAILED: list[str] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        FAILED.append(name)


class Client:
    def __init__(self, base: str):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.jar), NoRedirect()
        )

    def call(self, method: str, path: str, body=None, origin: bool = True) -> tuple[int, dict | str]:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        if data is not None:
            req.add_header("content-type", "application/json")
        if origin:
            req.add_header("origin", self.base)
        try:
            with self.opener.open(req, timeout=60) as res:
                raw = res.read().decode()
                status = res.status
        except urllib.error.HTTPError as err:
            raw = err.read().decode()
            status = err.code
        try:
            return status, json.loads(raw)
        except json.JSONDecodeError:
            return status, raw


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


def cli(*args: str) -> str:
    out = subprocess.run(
        ["npm", "run", "-s", "user", "--", *args], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return out.stdout


def token_for(email: str, role: str = "user") -> str:
    m = re.search(r"#([\w-]{20,})", cli("add", email, "--role", role))
    assert m, "no link printed"
    return m.group(1)


def login(base: str, email: str, role: str = "user") -> Client:
    c = Client(base)
    status, body = c.call("POST", "/api/auth/verify", {"token": token_for(email, role)})
    assert status == 200 and body.get("ok"), f"login of {email} failed: {status} {body}"
    return c


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default="http://localhost:3150")
    base = ap.parse_args().server.rstrip("/")
    a_mail, b_mail, ed_mail = "a@test.invalid", "b@test.invalid", "editor@test.invalid"
    # a clean start: the accounts from an earlier run go
    for e in (a_mail, b_mail, ed_mail):
        subprocess.run(["psql", "-XAtq", "postgresql://garant:garant@localhost/garant", "-c",
                        f"DELETE FROM users WHERE email = '{e}'"], check=True)
    try:
        anon = Client(base)
        status, me = anon.call("GET", "/api/me")
        check("login is offered", status == 200 and me.get("enabled") is True and me.get("user") is None, str(me))
        check("anonymous store read refused", anon.call("GET", "/api/me/store")[0] == 401)
        check("anonymous store write refused",
              anon.call("PUT", "/api/me/store", {"values": {"bookmarks": []}})[0] == 401)
        s, _ = anon.call("POST", "/api/auth/request", {"email": "nobody@test.invalid", "locale": "ru"}, origin=False)
        check("link request without Origin refused", s == 403)
        s, body = anon.call("POST", "/api/auth/request", {"email": "not-an-email", "locale": "ru"})
        check("bad address refused", s == 400)

        # one-time token
        tok = token_for(a_mail)
        a = Client(base)
        s1, _ = a.call("POST", "/api/auth/verify", {"token": tok})
        s2, _ = Client(base).call("POST", "/api/auth/verify", {"token": tok})
        check("login link works", s1 == 200)
        check("login link works only once", s2 == 400)
        s, me = a.call("GET", "/api/me")
        check("session shows the account", isinstance(me, dict) and (me.get("user") or {}).get("email") == a_mail, str(me))

        # first login merges the browser's stores once
        local = {"bookmarks": [{"id": 29, "title": "ГК", "number": "ՀՕ-239", "lang": "hy", "at": "2026-12-01T10:00:00Z"}],
                 "marks:29": [{"anchor": "art-1", "color": "y"}], "lawScale": 3}
        s, body = a.call("POST", "/api/me/store/import", {"values": local})
        check("first login imports the browser's stores", s == 200 and body.get("values", {}).get("lawScale") == 3, str(body)[:200])
        s, body = a.call("POST", "/api/me/store/import", {"values": {"lawScale": 1, "bookmarks": []}})
        check("import runs only once per account", s == 200 and body.get("values", {}).get("lawScale") == 3, str(body)[:200])
        s, _ = a.call("PUT", "/api/me/store", {"values": {"journal": [{"kind": "search", "q": "залог", "at": "2026-12-09T08:00:00Z"}]}})
        check("store write", s == 200)
        s, _ = a.call("PUT", "/api/me/store", {"values": {"journal": []}}, origin=False)
        check("store write without Origin refused", s == 403)
        s, _ = a.call("PUT", "/api/me/store", {"values": {"ag-check-saved": []}})
        check("keys outside the synced list refused", s == 400)
        s, _ = a.call("PUT", "/api/me/store", {"values": {"journal": ["x" * 300_000]}})
        check("oversized value refused", s == 400)
        s, body = a.call("GET", "/api/me/store")
        check("store read back", s == 200 and body["values"].get("journal", [{}])[0].get("q") == "залог", str(body)[:200])

        # another account sees nothing of A's
        b = login(base, b_mail)
        s, body = b.call("GET", "/api/me/store")
        check("another account does not see the store", s == 200 and body.get("values") == {}, str(body)[:200])
        b.call("PUT", "/api/me/store", {"values": {"bookmarks": []}})
        s, body = a.call("GET", "/api/me/store")
        check("another account's write does not touch it", len(body["values"].get("bookmarks", [])) == 1)

        # editors' area
        s, _ = b.call("POST", "/api/admin/review", {"id": "x", "action": "approve"})
        check("plain user: editors' API closed", s == 404, str(s))
        s, page = b.call("GET", "/ru/admin/review")
        check("plain user: editors' page closed", isinstance(page, str) and "NEXT_HTTP_ERROR_FALLBACK;404" in page, str(s))
        s, page = anon.call("GET", "/ru/admin/review")
        check("anonymous: editors' page asks to log in", isinstance(page, str) and "/ru/login?next=" in page)
        s, _ = anon.call("POST", "/api/admin/review", {"id": "x", "action": "approve"})
        check("anonymous: editors' API asks to log in", s == 401, str(s))
        ed = login(base, ed_mail, "editor")
        s, body = ed.call("POST", "/api/admin/review", {"id": "no-such-answer", "action": "approve"})
        check("editor passes the check (unknown answer: 404 from the store, not the gate)", s == 404 and body == {"ok": False}, f"{s} {body}")
        s, _ = ed.call("POST", "/api/admin/review", {"id": "no-such-answer", "action": "approve"}, origin=False)
        check("editor write without Origin refused", s == 403)

        # logout
        s, _ = a.call("POST", "/api/auth/logout", {})
        s2, _ = a.call("GET", "/api/me/store")
        check("logout ends the session", s == 200 and s2 == 401)
        cli("disable", b_mail)
        check("disabled account loses its session", b.call("GET", "/api/me/store")[0] == 401)
    finally:
        for e in (a_mail, b_mail, ed_mail):
            subprocess.run(["psql", "-XAtq", "postgresql://garant:garant@localhost/garant", "-c",
                            f"DELETE FROM users WHERE email = '{e}'; DELETE FROM login_tokens WHERE email = '{e}'"], check=False)
    print(f"\n{'all passed' if not FAILED else f'{len(FAILED)} failed'}")
    return 1 if FAILED else 0


if __name__ == "__main__":
    sys.exit(main())
