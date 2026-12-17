"""Uptime check (step 15, stage 6): asks {SITE_URL}/api/health and tells the administrator in
Telegram when something is wrong, and once more when it is fine again. Run every 5 minutes:

    */5 * * * * cd /opt/garant && python3 -m scripts.ops.healthcheck

SITE_URL, TELEGRAM_BOT_TOKEN, WORKER_ALERT_CHAT from the environment. The last state is kept in
data/worker/health.json, so a lasting problem is reported once, not every 5 minutes.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / "data" / "worker" / "health.json"


def probe(site: str) -> tuple[bool, str]:
    try:
        with urllib.request.urlopen(site.rstrip("/") + "/api/health", timeout=20) as res:
            body = json.loads(res.read())
            return bool(body.get("ok")), json.dumps(body.get("checks", {}))
    except urllib.error.HTTPError as err:
        try:
            return False, json.dumps(json.loads(err.read()).get("checks", {}))
        except Exception:
            return False, f"HTTP {err.code}"
    except Exception as err:
        return False, f"no answer ({type(err).__name__})"


def tell(text: str) -> None:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("WORKER_ALERT_CHAT")
    print(text)
    if not token or not chat:
        return
    data = json.dumps({"chat_id": chat, "text": text}).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=data,
                                 headers={"content-type": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=20).read()
    except Exception as err:
        print(f"alert not sent: {err}", file=sys.stderr)


def main() -> int:
    site = os.environ.get("SITE_URL")
    if not site:
        print("SITE_URL is not set", file=sys.stderr)
        return 2
    ok, detail = probe(site)
    before = json.loads(STATE.read_text()) if STATE.exists() else {"ok": True}
    if ok != before.get("ok", True):
        tell(f"Сайт {site}: {'снова работает' if ok else 'проблема'} — {detail}")
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps({"ok": ok, "detail": detail}))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
