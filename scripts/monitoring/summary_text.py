"""Norm markers [[act_id:artN]] of a change's description as text, by the rule of the site
(lib/monitoring/summary.ts): when the word "article" or the same number already stands before the
marker, only the number is shown, so the text never reads "Статья ст. 106" or "статьи 21 ст. 21".

    render(text, "ru")                                    -> "Статья 106 дополнена"
    render(text, "ru", link=lambda aid, n, label: ...)    -> markdown links etc.
"""

from __future__ import annotations

import re
from typing import Callable

MARKER = re.compile(r"\[\[(\d+):art([\w.\-]+)\]\]")
WORD = re.compile(r"(?:стать[а-яё]*|ст\.|articles?|art\.|հոդված[ա-ֆ]*)\s*$", re.I)
LABEL = {"hy": "հոդված", "ru": "ст.", "en": "Art."}


def pieces(text: str) -> list:
    out: list = []
    last = 0
    for m in MARKER.finditer(text):
        before, art = text[last:m.start()], m[2]
        same = re.search(rf"(?<![\d.]){re.escape(art)}\s*\(?\s*$", before)
        label = "full"
        if same:
            before, label = before[:same.start()], "number"
        elif WORD.search(before):
            label = "number"
        if before:
            out.append(before)
        out.append((int(m[1]), art, label))
        last = m.end()
        if same and "(" in same[0] and text[last:last + 1] == ")":
            last += 1
    if last < len(text):
        out.append(text[last:])
    return out


def render(text: str, lang: str, link: Callable[[int, str, str], str] | None = None) -> str:
    def show(aid, art, label):
        shown = art if label == "number" else f"{LABEL[lang]} {art}"
        return link(aid, art, shown) if link else shown
    return "".join(p if isinstance(p, str) else show(*p) for p in pieces(text))
