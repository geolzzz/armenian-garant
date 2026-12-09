"""Language of a text field (fix-review-01, A1). Mirrors lib/ai/lang.ts.

A field passes when at least 60% of its own letters are in the expected script; quotes of norms
(«…», "…"), norm addresses, act numbers and footnote markers are left out first, since they may
stay in Armenian. Fields with fewer than 12 letters are not judged.
"""
from __future__ import annotations

import re

ARM = re.compile(r"[Ա-Ֆա-և]")
CYR = re.compile(r"[Ѐ-ӿ]")
LAT = re.compile(r"[A-Za-z]")
NAME = {"hy": "Armenian", "ru": "Russian", "en": "English"}
MIN_LETTERS = 12
MIN_SHARE = 0.6

_STRIP = [
    re.compile(r"«[^»]*»"),
    re.compile(r"„[^“”]*[“”]"),
    re.compile(r'"[^"]{0,400}"'),
    re.compile(r"\[\[[^\]]*\]\]"),
    re.compile(r"\b\d+:art[\w.:-]+"),
    re.compile(r"[Ա-Ֆ]{1,4}-\d+(?:-[Ա-Ֆ])?"),
    re.compile(r"\[(?:\d+|P\d+)\]"),
]


def own_words(text: str) -> str:
    for r in _STRIP:
        text = r.sub(" ", text)
    return text


def counts(text: str) -> dict[str, int]:
    t = own_words(text)
    return {"hy": len(ARM.findall(t)), "ru": len(CYR.findall(t)), "en": len(LAT.findall(t))}


def detect(text: str) -> str:
    c = counts(text)
    return "hy" if c["hy"] >= c["ru"] and c["hy"] >= c["en"] else "ru" if c["ru"] >= c["en"] else "en"


def is_in(text: str, lang: str) -> bool:
    c = counts(text or "")
    total = sum(c.values())
    return total < MIN_LETTERS or c[lang] / total >= MIN_SHARE


def wrong_fields(doc: dict, fields: list[str]) -> list[str]:
    """Trilingual fields ({"hy","ru","en"} or lists of them) whose language versions are off,
    as "field.lang" (e.g. "short_answer.ru", "steps[2].en")."""
    out = []
    for f in fields:
        v = doc.get(f)
        items = [(f, v)] if isinstance(v, dict) else [(f"{f}[{i}]", x) for i, x in enumerate(v or [])]
        for name, x in items:
            if not isinstance(x, dict):
                continue
            for lang in ("hy", "ru", "en"):
                if isinstance(x.get(lang), str) and not is_in(x[lang], lang):
                    out.append(f"{name}.{lang}")
    return out


def rule(strict: bool = False) -> str:
    r = ("LANGUAGES: every \"hy\" field is in Armenian, every \"ru\" field in Russian, every \"en\" field in "
         "English, even though the norms are Armenian. Only quotes of norms stay in Armenian.")
    if strict:
        r += " Your previous answer had fields in the wrong language and was rejected."
    return r
