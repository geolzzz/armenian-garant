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
    # punctuation at the end of a cut quote is not part of the norm's wording
    frags = [re.sub(r'^[\s"]+|[\s":;,.`]+$', "", f) for f in re.split(r"\s*(?:\.\.\.|…)\s*", normalize(quote))]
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


def _edit_distance(a: str, b: str, limit: int) -> int:
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        if min(cur) > limit:
            return limit + 1
        prev = cur
    return prev[-1]


def repair_quote(quote: str, text: str) -> str | None:
    """Same as repairQuote in verify.ts: the exact span of the norm for a whole quote with a few
    one-letter slips (at most one word in ten, digits and the negation չ- never differ)."""
    q = re.sub(r'^[\s"]+|[\s"]+$', "", normalize(quote))
    if len(q) < MIN_QUOTE or re.search(r"\.\.\.|…", q):
        return None
    qw = q.split(" ")
    tw = re.sub(r"\s+", " ", text).strip().split(" ")
    tn = [normalize(w) for w in tw]
    if len(qw) < 3 or len(qw) > len(tw):
        return None
    allowed = max(1, len(qw) // 10)
    strip = lambda w: re.sub(r'[":;,.)`]+$', "", re.sub(r'^["(]+', "", w))  # noqa: E731
    for s in range(len(tw) - len(qw) + 1):
        diff = 0
        for k, a in enumerate(qw):
            b = tn[s + k]
            if a == b or ((k == 0 or k == len(qw) - 1) and strip(a) == strip(b)):
                continue
            if re.search(r"\d", a + b) or re.sub(r"^չ", "", a) == re.sub(r"^չ", "", b):
                diff = allowed + 1
                break
            limit = 2 if max(len(a), len(b)) > 6 else 1
            if _edit_distance(a, b, limit) > limit:
                diff = allowed + 1
                break
            diff += 1
            if diff > allowed:
                break
        if diff <= allowed:
            return " ".join(tw[s : s + len(qw)])
    return None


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
