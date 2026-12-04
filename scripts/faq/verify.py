"""Python copy of the citation check of the AI lawyer (lib/ai/verify.ts, lib/ai/norms.ts).

A citation passes when
  1. its address exists in the act (public/data/acts/{id}.json),
  2. the act is the Armenian original and its edition is in force today,
  3. the quote, after the same normalisation as verify.ts, is a verbatim part of the norm's text
     (a quote cut with "…" matches fragment by fragment, in order; fragments >= 12 characters).
Keep this file in step with lib/ai/verify.ts.
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import date
from functools import lru_cache
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ACTS = REPO / "public" / "data" / "acts"
ADDRESS_RE = re.compile(r"^(\d+)(?::art([\w.-]+))?(?::p([\w.-]+))?(?::pt([\w.-]+))?$")
MIN_QUOTE = 12


def parse_address(address: str):
    m = ADDRESS_RE.match(address.strip())
    if not m:
        return None
    act, art, part, point = m.groups()
    if (part and not art) or (point and not part):
        return None
    return int(act), art, part, point


@lru_cache(maxsize=256)
def load_act(arlis_id: int):
    path = ACTS / f"{arlis_id}.json"
    return json.loads(path.read_text("utf-8")) if path.exists() else None


def find_article(nodes, number):
    for n in nodes or []:
        if n.get("kind") == "article" and n.get("number") == number:
            return n
        inner = find_article(n.get("children"), number)
        if inner:
            return inner
    return None


def _part_text(p) -> str:
    out = [p.get("text", "")]
    for pt in p.get("points") or []:
        out.append(f"{pt['number']}) {pt.get('text', '')}")
        for sp in pt.get("subpoints") or []:
            out.append(f"{sp['number']}) {sp.get('text', '')}")
    return "\n".join(out)


def norm_text(act, article, part=None, point=None):
    a = find_article(act.get("structure"), article)
    if not a:
        return None
    if not part:
        return "\n".join([*(a.get("intro") or []), *(_part_text(p) for p in a.get("parts") or [])])
    p = next((x for x in a.get("parts") or [] if x.get("number") == part), None)
    if not p:
        return None
    if not point:
        return _part_text(p)
    pt = next((x for x in p.get("points") or [] if x.get("number") == point), None)
    if not pt:
        return None
    return "\n".join([pt.get("text", ""), *(f"{s['number']}) {s.get('text', '')}" for s in pt.get("subpoints") or [])])


def normalize(s: str) -> str:
    s = unicodedata.normalize("NFC", s)
    s = s.replace("և", "եւ").replace("։", ":")
    s = re.sub(r"[՝´]", "`", s).replace("․", ".")
    s = re.sub(r"[՛՜՞]", "", s)
    s = re.sub(r"[«»“”„‚\"‘’'՚]", '"', s)
    s = re.sub(r"[‐‑‒–—―֊]", "-", s)
    s = re.sub(r"[  -​ ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def quote_matches(quote: str, text: str) -> bool:
    hay = normalize(text)
    frags = [re.sub(r'^[\s"]+|[\s"]+$', "", f) for f in re.split(r"\s*(?:\.\.\.|…)\s*", normalize(quote))]
    frags = [f for f in frags if f]
    if not frags or any(len(f) < MIN_QUOTE for f in frags):
        return False
    at = 0
    for f in frags:
        i = hay.find(f, at)
        if i < 0:
            return False
        at = i + len(f)
    return True


def in_force(act, today: str) -> bool:
    if act.get("status") != "active":
        return False
    to = (act.get("edition_valid") or {}).get("to")
    return not to or to >= today


def check(address: str, quote: str, today: str | None = None) -> str | None:
    """None when the citation passes, otherwise the reason: address, translation, not_in_force, quote."""
    today = today or date.today().isoformat()
    a = parse_address(address)
    if not a or not a[1]:
        return "address"
    act = load_act(a[0])
    text = norm_text(act, a[1], a[2], a[3]) if act else None
    if text is None:
        return "address"
    if act.get("lang") != "hy" and act.get("original_id") != act.get("arlis_id"):
        return "translation"
    if not in_force(act, today):
        return "not_in_force"
    if not quote_matches(quote, text):
        return "quote"
    return None


def addressWithin(address: str, scope: str) -> bool:  # noqa: N802 (same name as lib/data/address.ts)
    """True when `address` is `scope` itself or lies inside it (a part or point of an article)."""
    return address == scope or address.startswith(scope + ":")
