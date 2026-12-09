"""Cleaning of the text before the first article (fix-review-01, B2).

ARLIS documents start with what is left of the source file: the word "Contents" of an embedded
table of contents, the header set in spaced capitals ("ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ / Օ Ր Ե Ն Ք Ը"),
the line on the adoption ("Ընդունված է 2004 թվականի նոյեմբերի 9-ին"), the act's title again, and
the first chapter heading, which the structure already has. None of it is normative text: the
title and the dates are in the metadata ("About" tab), the heading is in the structure.

clean_preamble() removes only lines of these kinds; everything else (a real preamble, notes on
amendments in parentheses) stays. The removed lines are kept in the act as "source_header".
"""
from __future__ import annotations

import re

CONTENTS = re.compile(r"^(Բովանդակություն|Содержание|Оглавление|Contents|Table of contents)\.?$", re.I)
ADOPTED = re.compile(
    r"^(Ընդունված\s+է|Ընդունվել\s+է|Принят[ао]?|Adopted)\b.{0,120}$", re.I)
OFFICIAL = re.compile(r"^(OFFICIAL\s+TRANSLATION|ОФИЦИАЛЬНЫЙ\s+ПЕРЕВОД|ՊԱՇՏՈՆԱԿԱՆ\s+ԹԱՐԳՄԱՆՈՒԹՅՈՒՆ)$", re.I)
HEADING = re.compile(
    r"^(ԳԼՈՒԽ|ԲԱԺԻՆ|ՄԱՍ|ГЛАВА|РАЗДЕЛ|ЧАСТЬ|CHAPTER|SECTION|PART)\s*[\dIVXLC]+(\.\d+)?\.?$", re.I)
# Words of a document header: the state's name and the kind of act.
HEADER_WORDS = {
    "ՀԱՅԱՍՏԱՆԻ", "ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ", "ՀՀ", "ՕՐԵՆՔԸ", "ՕՐԵՆՔ", "ՕՐԵՆՍԳԻՐՔ", "ՍԱՀՄԱՆԱԴՐԱԿԱՆ",
    "ЗАКОН", "РЕСПУБЛИКИ", "АРМЕНИЯ", "РА", "КОНСТИТУЦИОННЫЙ", "КОДЕКС",
    "LAW", "OF", "THE", "REPUBLIC", "ARMENIA", "CONSTITUTIONAL", "CODE", "RA",
}


def _unspace(line: str) -> str:
    """'Օ Ր Ե Ն Ք Ը' -> 'ՕՐԵՆՔԸ'; 'Գ Լ ՈՒ Խ I' -> 'ԳԼՈՒԽ I' (letters set apart in a header)."""
    return re.sub(r"(?<!\S)((?:\S{1,2} ){2,}\S{1,2})(?!\S)", lambda m: m.group(1).replace(" ", ""), line)


def _words(s: str) -> list[str]:
    return re.findall(r"[\w֊-]+", s.upper())


def _segmentable(s: str, words: set[str]) -> bool:
    """True when `s` (spaces removed) is a run of known words: "РЕСПУБЛИКИАРМЕНИЯ"."""
    s = re.sub(r"[\s.,]", "", s.upper())
    ok = [True] + [False] * len(s)
    for i in range(1, len(s) + 1):
        ok[i] = any(ok[i - len(w)] and s[i - len(w):i] == w for w in words if len(w) <= i)
    return bool(s) and ok[-1]


def _is_caps(s: str) -> bool:
    letters = [c for c in s if c.isalpha()]
    return len(letters) >= 2 and all(not c.islower() for c in letters)


def _title_words(title: str) -> set[str]:
    t = re.sub(r"\bՀՀ\b", "ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ", title.upper())
    t = re.sub(r"\bРА\b", "РЕСПУБЛИКИ АРМЕНИЯ", t)
    return set(_words(t)) | HEADER_WORDS


def _first_heading(structure: list[dict]) -> set[str]:
    """Words of the first heading of the structure (label and title), to spot its copy."""
    for n in structure or []:
        if n.get("kind") != "article":
            return set(_words(f"{n.get('title') or ''}"))
        break
    return set()


def clean_preamble(preamble: list[str], title: str, structure: list[dict] | None = None) -> tuple[list[str], list[dict]]:
    """(kept lines, removed lines as {"text", "why"}). Only the leading header block and a copy of
    the first heading at the end are touched; a line in between that is not header stops the scan."""
    lines = list(preamble or [])
    removed: list[dict] = []
    tw = _title_words(title or "")
    head = _first_heading(structure or [])

    def kind(line: str) -> str | None:
        s = line.strip()
        if len(s) > 200:
            return None  # a header line is short; long text is never touched
        u = _unspace(s)
        if CONTENTS.match(s):
            return "contents"
        if OFFICIAL.match(u):
            return "header"
        if ADOPTED.match(s):
            return "adopted"
        if _is_caps(u):
            ws = _words(u)
            if ws and (all(w in tw for w in ws) or _segmentable(u, tw)):
                return "header"  # the state's name, the kind of act, the title
            # "ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ ԱՆՏԱՌԱՅԻՆ ՕՐԵՆՍԳԻՐՔ ԳԼՈՒԽ 1 ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ"
            m = re.search(r"\b(ԳԼՈՒԽ|ԲԱԺԻՆ|ГЛАВА|РАЗДЕЛ|CHAPTER|SECTION)\s*[\dIVXLC]+\.?\s*(.*)$", u, re.I)
            if m and m.start() > 0 and all(w in tw for w in _words(u[: m.start()])):
                return "title+heading"
        return None

    def is_note(line: str) -> bool:
        return bool(re.match(r"^\(.*\)$", line.strip()))

    # the leading block; notes in parentheses ("(Закон отредактирован …)") stay and do not stop it
    notes: list[str] = []
    i = 0
    while i < len(lines):
        if is_note(lines[i]):
            notes.append(lines[i])
            i += 1
            continue
        if lines[i].strip().startswith("(") and ")" not in lines[i]:
            # a note over several lines: "(Закон отредактирован в соответствии" / "с HO-67-N …)"
            j = i
            while j < len(lines) and ")" not in lines[j] and j - i < 4:
                j += 1
            if j < len(lines) and lines[j].strip().endswith(")"):
                notes.extend(lines[i:j + 1])
                i = j + 1
                continue
        k = kind(lines[i])
        if not k:
            break
        if k == "title+heading":
            # "ՀԱՅԱՍՏԱՆԻ … ՕՐԵՆՍԳԻՐՔ ԳԼՈՒԽ 1 ԸՆԴՀԱՆՈՒՐ ԴՐՈՒՅԹՆԵՐ": the title goes, the heading stays
            # (the structure of such acts has no chapters, so it is the only trace of chapter 1)
            u = _unspace(lines[i].strip())
            m = re.search(r"\b(ԳԼՈՒԽ|ԲԱԺԻՆ|ГЛАВА|РАЗДЕЛ|CHAPTER|SECTION)\s*[\dIVXLC]", u, re.I)
            removed.append({"text": u[: m.start()].strip(), "why": "header"})
            lines[i] = re.sub(r"^(\D+?)(?=[\dIVXLC])", r"\1 ", u[m.start():]).replace("  ", " ")
            break
        removed.append({"text": lines[i], "why": k})
        i += 1
    rest = notes + lines[i:]
    # a copy of the first heading at the end: "ГЛАВА I" / "ОБЩИЕ ПОЛОЖЕНИЯ"
    tail: list[dict] = []
    while rest and head:
        s = _unspace(rest[-1].strip())
        if HEADING.match(s) or (_is_caps(s) and set(_words(s)) <= head):
            tail.insert(0, {"text": rest.pop(), "why": "heading"})
            continue
        break
    # the title repeated after the header ("О НАКОПИТЕЛЬНЫХ ПЕНСИЯХ") is header as well, even
    # when a note in parentheses stands between
    kept: list[str] = []
    for line in rest:
        if not kept or all(is_note(x) for x in kept):
            k = kind(line)
            if k in ("header", "adopted", "contents"):
                removed.append({"text": line, "why": k})
                continue
        kept.append(line)
    return kept, removed + tail
