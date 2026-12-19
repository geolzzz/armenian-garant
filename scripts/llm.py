"""Model access for the data scripts (glossary, translations): one OpenAI-compatible
/chat/completions endpoint, responses cached in data/raw/llm-cache/ so that a rerun asks nothing
twice.

Environment:
    LLM_BASE_URL   default https://integrate.api.nvidia.com/v1
    LLM_MODEL      default z-ai/glm-5.3-flash
    LLM_API_KEY    or NVIDIA_API_KEY
    LLM_RPM        requests per minute across threads (default 30)
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "raw" / "llm-cache"

BASE_URL = os.environ.get("LLM_BASE_URL", "https://integrate.api.nvidia.com/v1").rstrip("/")
MODEL = os.environ.get("LLM_MODEL", "z-ai/glm-5.3-flash")
RPM = float(os.environ.get("LLM_RPM", "30"))

_lock = threading.Lock()
_next_at = 0.0


def _key() -> str:
    key = os.environ.get("LLM_API_KEY") or os.environ.get("NVIDIA_API_KEY")
    if not key:
        raise SystemExit("Set LLM_API_KEY or NVIDIA_API_KEY")
    return key


def _throttle() -> None:
    global _next_at
    with _lock:
        now = time.monotonic()
        wait = _next_at - now
        _next_at = max(now, _next_at) + 60.0 / RPM
    if wait > 0:
        time.sleep(wait)


def _strip(text: str) -> str:
    text = re.sub(r"<think>.*?(</think>|$)", "", text, flags=re.S)
    return text.strip()


def first_json(text: str):
    """The first complete JSON object or array in a model reply (fences and prose around it allowed)."""
    text = _strip(text)
    starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
    if not starts:
        return None
    start = min(starts)
    depth, in_str, esc = 0, False, False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        elif ch == '"':
            in_str = True
        elif ch in "{[":
            depth += 1
        elif ch in "}]":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(text[start : i + 1])
                except json.JSONDecodeError:
                    return None
    return None


def chat(system: str, user: str, *, max_tokens: int = 8000, effort: str = "low",
         temperature: float = 0.2, retries: int = 4) -> str:
    """The reply text; cached by the full request."""
    body = {
        "model": MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "max_tokens": max_tokens,
        "temperature": temperature,
        "reasoning_effort": effort,
    }
    digest = hashlib.sha256(json.dumps([BASE_URL, body], ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    path = CACHE / digest[:2] / f"{digest}.json"
    if path.exists():
        return json.loads(path.read_text("utf-8"))["content"]
    for attempt in range(retries + 1):
        _throttle()
        req = urllib.request.Request(
            f"{BASE_URL}/chat/completions",
            data=json.dumps(body).encode(),
            headers={"content-type": "application/json", "authorization": f"Bearer {_key()}"},
        )
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = json.load(r)
            content = (data["choices"][0]["message"].get("content") or "")
            if not content.strip():  # reasoning used up the budget, or a hiccup: retry, never cache
                if attempt == retries:
                    return ""
                time.sleep(3)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"model": MODEL, "content": content}, ensure_ascii=False), "utf-8")
            return content
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == retries:
                raise RuntimeError(f"HTTP {e.code}: {e.read()[:300]!r}") from None
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt == retries:
                raise RuntimeError(str(e)) from None
        time.sleep(3 * 2**attempt)
    raise RuntimeError("unreachable")


def chat_json(system: str, user: str, **kw):
    """Parsed JSON reply, or None if the model did not return valid JSON."""
    return first_json(chat(system, user, **kw))
