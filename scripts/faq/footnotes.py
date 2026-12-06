"""Footnotes of editorial answers by norm address (fix-review-01, A2). Mirrors lib/ai/markers.ts
and the footnote check of lib/ai/verify.ts (checkFootnotes) with the prompt of lib/ai/prompts/ask.ts
(CLAIM_SYSTEM). Keep them in step.

The model writes [[227661:art27:p3]] at the statement a norm supports; numbers [1], [2] are given
only when the answer is shown, in order of first appearance. A reviewer model judges every pair
"sentence - norm of its footnote": yes / partial / no; "no" removes that footnote.
"""
from __future__ import annotations

import re

from scripts import llm
from scripts.faq import verify

MARKER = re.compile(r"\[\[\s*(\d+:art[^\]\s]+?)\s*\]\]")
LEGACY = re.compile(r"\[(\d{1,3})\]")
NORM_CHARS = 2500
MAX_CLAIMS = 40

CLAIM_SYSTEM = """You check footnotes of an answer about the law of the Republic of Armenia. Each item is one statement from the answer and the text of the norm its footnote points to (the edition in force).

For every item decide whether this norm supports this statement:
- "yes": the norm says what the statement says (in other words is fine).
- "partial": the norm supports part of the statement; another part (an amount, a term, a condition, an exception) is not in this norm.
- "no": the norm is about something else, or says something different from the statement.
Judge only by the text of the norm given with the item, not by other norms or your own knowledge. A statement that only explains or introduces (e.g. "this means the person does not have to come in person") is "yes" when it follows directly from the norm.
"why": one short sentence in English. Return one result per item, with its id.
Reply with JSON only: {"items": [{"id": "c0", "verdict": "yes", "why": ""}]}"""


def addresses(text: str) -> list[str]:
    return MARKER.findall(text or "")


def legacy_to_address(text: str, addrs: list[str]) -> str:
    def sub(m):
        i = int(m.group(1)) - 1
        return f"[[{addrs[i]}]]" if 0 <= i < len(addrs) else m.group(0)
    return LEGACY.sub(sub, text or "")


def tidy(text: str) -> str:
    text = re.sub(r"[ \t]+([.,;:։!?)])", r"\1", text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    return re.sub(r" +$", "", text, flags=re.M)


def keep_markers(text: str, keep: set[str]) -> str:
    return tidy(MARKER.sub(lambda m: m.group(0) if m.group(1) in keep else "", text or ""))


def norm_order(texts: list[str], known: list[str]) -> list[str]:
    order: list[str] = []
    for t in texts:
        for a in addresses(t):
            if a in known and a not in order:
                order.append(a)
    return order + [a for a in known if a not in order]


def render(text: str, order: list[str]) -> str:
    num = {a: i + 1 for i, a in enumerate(order)}
    out = MARKER.sub(lambda m: f"[{num[m.group(1)]}]" if m.group(1) in num else "", text or "")
    return tidy(re.sub(r"(\[\d+\])(?:\s*\1)+", r"\1", out))


SENT = re.compile(r"(?<=[.!?։;:])((?:\s*\[\[[^\]]+\]\])*)\s+(?=\S)")


def sentences(text: str) -> list[str]:
    out = []
    for para in re.split(r"\n+", text or ""):
        para = SENT.sub(lambda m: m.group(1) + "\n", para)
        out += [s.strip() for s in para.split("\n") if s.strip()]
    return out


def claims_of(texts: list[str]) -> list[dict]:
    out = []
    for i, t in enumerate(texts):
        for raw in sentences(t):
            addrs = list(dict.fromkeys(addresses(raw)))
            if not addrs:
                continue
            sentence = tidy(MARKER.sub("", raw)).strip()
            out += [{"text": i, "raw": raw, "sentence": sentence, "address": a} for a in addrs]
    return out


def drop_claim(text: str, raw: str, address: str) -> str:
    at = text.find(raw)
    if at < 0:
        return text
    fixed = tidy(re.sub(r"\[\[\s*" + re.escape(address) + r"\s*\]\]", "", raw))
    return text[:at] + fixed + text[at + len(raw):]


def unit_text(address: str) -> str:
    a = verify.parse_address(address)
    act = verify.load_act(a[0]) if a else None
    t = (verify.norm_text(act, a[1], a[2], a[3]) if act and a[1] else None) or ""
    return t if len(t) <= NORM_CHARS else t[:NORM_CHARS] + "…"


def judge(claims: list[dict]) -> list[dict] | None:
    """Verdicts for the claims, or None when the reviewer gave no complete answer."""
    if not claims:
        return []
    items = claims[:MAX_CLAIMS]
    user = "\n".join(
        f'<item id="c{i}">\n<statement>\n{c["sentence"]}\n</statement>\n<norm address="{c["address"]}">\n'
        f'{unit_text(c["address"])}\n</norm>\n</item>' for i, c in enumerate(items))
    for _ in range(2):
        res = llm.chat_json(CLAIM_SYSTEM, user, max_tokens=6000, effort="low")
        got = {r.get("id"): r for r in (res or {}).get("items", []) if isinstance(r, dict)} if isinstance(res, dict) else {}
        if all(f"c{i}" in got and got[f"c{i}"].get("verdict") in ("yes", "partial", "no") for i in range(len(items))):
            return [dict(c, verdict=got[f"c{i}"]["verdict"], why=str(got[f"c{i}"].get("why") or ""))
                    for i, c in enumerate(items)]
    return None


def check(texts: list[str]) -> tuple[list[str], list[dict] | None]:
    """(texts with unsupported footnotes removed, verdicts or None if the reviewer failed)."""
    verdicts = judge(claims_of(texts))
    if verdicts is None:
        return texts, None
    out = list(texts)
    for v in verdicts:
        if v["verdict"] == "no":
            out[v["text"]] = drop_claim(out[v["text"]], v["raw"], v["address"])
    return out, verdicts
