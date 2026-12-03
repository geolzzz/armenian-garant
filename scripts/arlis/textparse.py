"""HTML body -> normalized lines -> structure (sections, chapters, articles, parts, points).

Pure functions, no I/O: used by parse_structure.py, validate.py and fetch_updates.py.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

import lxml.html
from lxml import etree

# ---------------------------------------------------------------- text normalization

_NUM_DOT = re.compile(r"(?<=\d)[\u2024\u0589\u2027](?=\d)")
_WS = re.compile(r"[ \t  -​  　\r\n]+")
_SPACED_WORD = re.compile(r"^(?:[^\W\d_]{1,2} ){2,}[^\W\d_]{1,2}(?= |$)")


def normalize(text: str) -> str:
    """NFC, one form of the «և» ligature, single spaces. Armenian punctuation is kept."""
    text = unicodedata.normalize("NFC", text)
    text = text.replace("եւ", "և")  # ե + ւ -> և
    text = text.replace("﻿", "").replace("­", "")
    return _WS.sub(" ", text).strip().lstrip("\u2696 ")  # "⚖" = arlis.am link icon, not law text


def unspace_heading(line: str) -> str:
    """'Գ Լ ՈՒ Խ 1' -> 'ԳԼՈՒԽ 1', 'О Р Е Н С Г И Р К' -> 'ОРЕНСГИРК'."""
    m = _SPACED_WORD.match(line)
    if not m:
        return line
    return m.group(0).replace(" ", "") + line[m.end():]


# ---------------------------------------------------------------- HTML -> lines

_LEAD_SYMBOLS = re.compile(r"^[^\w(«]+")
_TRANSFORMS = {"uppercase": str.upper, "lowercase": str.lower}
_TT_RE = re.compile(r"text-transform\s*:\s*(uppercase|lowercase)", re.I)
_DIGIT_END = re.compile(r"\d\s*$")


@dataclass
class Line:
    text: str
    heading: bool = False  # came from an article heading table
    table: bool = False  # came from a data table


def _text_of(el, transform=None) -> str:
    """text_content() honouring CSS text-transform and turning <sup>N</sup> after a digit into '.N'."""
    out: list[str] = []

    def walk(node, tf):
        if not isinstance(node.tag, str):  # comments, PIs
            if node.tail:
                out.append(tf(node.tail) if tf else node.tail)
            return
        m = _TT_RE.search(node.get("style") or "")
        own = _TRANSFORMS[m.group(1).lower()] if m else tf
        tag = node.tag.lower()
        if tag == "br":
            out.append(" ")
        elif tag == "sup":
            inner = "".join(node.itertext()).strip()
            prev = "".join(out)
            if inner.isdigit() and _DIGIT_END.search(prev):
                out[:] = [prev.rstrip(), "." + inner]
            else:
                out.append(inner)
        else:
            if node.text:
                out.append(own(node.text) if own else node.text)
            for child in node:
                walk(child, own)
        if node.tail:
            out.append(tf(node.tail) if tf else node.tail)

    m = _TT_RE.search(el.get("style") or "")
    tf = _TRANSFORMS[m.group(1).lower()] if m else transform
    if el.text:
        out.append(tf(el.text) if tf else el.text)
    for child in el:
        walk(child, tf)
    return "".join(out)


_BLOCK_TAGS = {"p", "table", "div", "tr", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "center"}


def _has_blocks(el) -> bool:
    """True for an inline element (strong, font, span...) that the parser made wrap whole paragraphs."""
    return any(isinstance(d.tag, str) and d.tag.lower() in _BLOCK_TAGS for d in el.iterdescendants())


def html_to_lines(body: str) -> list[Line]:
    if not body or not body.strip():
        return []
    try:
        doc = lxml.html.document_fromstring(body)
    except (etree.ParserError, ValueError):
        return []
    # Walk the whole <body>: broken source markup (tables inside <p>, stray closing tags)
    # makes the parser move text out of the div it was written in, so picking a div loses text.
    container = doc.find("body")
    if container is None:
        container = doc
    lines: list[Line] = []

    def emit(text: str, **kw):
        t = normalize(text)
        if t:
            lines.append(Line(t, **kw))

    def handle(el):
        if not isinstance(el.tag, str):
            return
        tag = el.tag.lower()
        if tag == "table":
            rows = el.xpath(".//tr")
            cells = [c for c in rows[0].xpath("./td|./th")] if len(rows) == 1 else []
            if len(cells) == 2:
                first = _LEAD_SYMBOLS.sub("", normalize(_text_of(cells[0])))  # live site adds a "⚖" link
                if ARTICLE_RE.match(first):
                    emit(first + " " + _text_of(cells[1]), heading=True)
                    return
            for r in rows:
                cell_texts = [normalize(_text_of(c)) for c in r.xpath("./td|./th")]
                emit(" | ".join(t for t in cell_texts if t), table=True)
        elif tag in ("div", "body", "html", "tbody", "center", "blockquote", "ol", "ul", "section") or _has_blocks(el):
            if el.text and el.text.strip():
                emit(el.text)
            for child in el:
                handle(child)
                if child.tail and child.tail.strip():
                    emit(child.tail)
        else:  # p, h1.., li, strong at top level, etc.
            emit(_text_of(el))

    handle(container)
    return lines


# ---------------------------------------------------------------- patterns

NUM = r"(\d+(?:[.\-]\d+)*)"
ARTICLE_RE = re.compile(rf"^(?:Հոդված|ՀՈԴՎԱԾ|Статья|СТАТЬЯ|Article|ARTICLE)\s*{NUM}\s*[.:։]?\s*(.*)$")
CHAPTER_RE = re.compile(rf"^(?:ԳԼՈՒԽ|Գլուխ|ГЛАВА|Глава|CHAPTER|Chapter)\s*{NUM}\s*[.:։]?\s*(.*)$")
SECTION_RE = re.compile(
    r"^(?:(?:ԲԱԺԻՆ|Բաժին|ԵՆԹԱԲԱԺԻՆ|ՄԱՍ|РАЗДЕЛ|Раздел|ПОДРАЗДЕЛ|SECTION|Section|PART|Part)\s*([\dIVXLC]+(?:[.\-]\d+)*)\s*[.:։]?\s*(.*)"
    r"|([Ա-Ֆ]+\s+(?:ԲԱԺԻՆ|ԵՆԹԱԲԱԺԻՆ|ՄԱՍ))\s*[.:։]?\s*(.*)"
    r"|(РАЗДЕЛ\s+[А-ЯЁ]+|ЧАСТЬ\s+[А-ЯЁ]+)\s*[.:]?\s*(.*)"
    r"|((?:ԸՆԴՀԱՆՈՒՐ|ՀԱՏՈՒԿ)\s+ՄԱՍ|(?:ОБЩАЯ|ОСОБЕННАЯ)\s+ЧАСТЬ|(?:GENERAL|SPECIAL)\s+PART)\s*[.:։]?\s*(.*)"
    r")$"
)
PART_RE = re.compile(rf"^{NUM}\s*[.։](?!\d)\s*(.*)$")
POINT_RE = re.compile(rf"^{NUM}\s*\)\s*(.*)$")
SUBPOINT_RE = re.compile(r"^([ա-ֆ]{1,2}|[а-яё]|[a-z])\s*[).]\s+(.+)$")
ANNEX_RE = re.compile(r"^(?:Հավելված|ՀԱՎԵԼՎԱԾ|Приложение|ПРИЛОЖЕНИЕ|Annex|ANNEX|Appendix)(?:\s+(?:N|№|թիվ)?\s*\d+[\w.\-]*)?\s*[.:]?$")
_CHANGE_WORDS = (
    r"փոփ|լրաց|ուժը\s+կորց|ուժը\s+կորցր|խմբ|ճանաչվ|չի\s+գործում|կասեց|"
    r"измен|дополн|утрат|исключ|приостанов|редакц|"
    r"amend|supplement|repeal|invalid|lost\s+force"
)
NOTE_RE = re.compile(rf"^\((?=[^)]*(?:{_CHANGE_WORDS}))[^\n]*\)\.?$", re.I)
REPEALED_RE = re.compile(r"ուժը\s+կորց|утратил|утратила|исключен|repealed|lost\s+force|invalid", re.I)


def _num_key(number: str) -> tuple:
    return tuple(int(x) for x in re.split(r"[.\-]", number) if x.isdigit())


def _article_sequence(lines: list[Line]) -> dict[int, str]:
    """Line index -> article number for headings that belong to this act.

    Keeps the longest increasing run of article numbers. Headings outside it are either
    quoted articles of other acts, or numbers whose superscript was lost ("10711" for
    1071 with superscript 1); the latter are repaired to "1071.1" when that fits.
    """
    cand = []
    for idx, ln in enumerate(lines):
        if ln.table:
            continue
        m = ARTICLE_RE.match(ln.text)
        if m:
            num = m.group(1).replace("-", ".")
            cand.append((idx, num, _num_key(num)))
    if not cand:
        return {}
    for k in range(1, len(cand) - 1):  # "679", "679", "681" in the source -> second one is 680
        (i0, n0, k0), (i1, n1, k1), (_, _, k2) = cand[k - 1], cand[k], cand[k + 1]
        if k1 == k0 and len(k1) == 1 and len(k2) >= 1 and k2[0] == k1[0] + 2:
            cand[k] = (i1, str(k1[0] + 1), (k1[0] + 1,))
    for k in range(1, len(cand)):  # lost superscripts: "221" right after 22, with 23 still to come -> 22.1
        idx, num, key = cand[k]
        prev_base = str(cand[k - 1][2][0]) if cand[k - 1][2] else ""
        if not (num.isdigit() and prev_base and len(num) > len(prev_base) and num.startswith(prev_base)):
            continue
        suffix = num[len(prev_base):]
        if suffix.startswith("0") or int(num) <= int(prev_base) + 1:
            continue
        later = [c[2][0] for c in cand[k + 1 : k + 40] if c[2]]
        if int(prev_base) + 1 in later:
            fixed = f"{prev_base}.{suffix}"
            cand[k] = (idx, fixed, _num_key(fixed))
    # longest strictly increasing subsequence (patience sorting with back-pointers)
    import bisect

    tails: list[tuple] = []
    tail_idx: list[int] = []
    prev = [-1] * len(cand)
    for k, (_, _, key) in enumerate(cand):
        pos = bisect.bisect_left(tails, key)
        if pos == len(tails):
            tails.append(key)
            tail_idx.append(k)
        else:
            tails[pos] = key
            tail_idx[pos] = k
        prev[k] = tail_idx[pos - 1] if pos else -1
    keep = set()
    k = tail_idx[-1]
    while k != -1:
        keep.add(k)
        k = prev[k]

    accepted: dict[int, str] = {}
    last_num, last_key = None, ()
    for k, (idx, num, key) in enumerate(cand):
        if k in keep:
            accepted[idx] = num
            last_num, last_key = num, key
            continue
        if last_num and num.isdigit() and num.startswith(last_num.split(".")[0]) and len(num) > len(last_num.split(".")[0]):
            base = last_num.split(".")[0]
            fixed = base + "." + num[len(base):]
            fkey = _num_key(fixed)
            nxt = next((cand[j][2] for j in range(k + 1, len(cand)) if j in keep), None)
            if fkey > last_key and (nxt is None or fkey < nxt):
                accepted[idx] = fixed
                last_num, last_key = fixed, fkey
    return accepted


def _is_upper_title(line: str) -> bool:
    letters = [c for c in re.sub(r"\([^)]*\)", "", line) if c.isalpha()]
    return bool(letters) and sum(c.isupper() for c in letters) / len(letters) > 0.8 and len(line) < 400


# ---------------------------------------------------------------- structure parsing


@dataclass
class ParseResult:
    preamble: list[str] = field(default_factory=list)
    structure: list[dict] = field(default_factory=list)
    parts: list[dict] = field(default_factory=list)  # top-level parts for acts without articles
    annexes: list[dict] = field(default_factory=list)
    article_count: int = 0
    warnings: list[str] = field(default_factory=list)


def _new_part(number: str, text: str, numbered: bool = True) -> dict:
    p = {"number": number, "text": text, "points": []}
    if not numbered:
        p["numbered"] = False
    return p


class _Body:
    """Collects parts/points/subpoints/notes for one article (or for the act body)."""

    def __init__(self) -> None:
        self.parts: list[dict] = []
        self.notes: list[str] = []
        self.raw: list[str] = []

    def add(self, line: str) -> None:
        self.raw.append(line)
        if NOTE_RE.match(line):
            self.notes.append(line)
            return
        m = PART_RE.match(line)
        if m and m.group(2):
            self.parts.append(_new_part(m.group(1), m.group(2)))
            return
        m = POINT_RE.match(line)
        if m and m.group(2):
            if not self.parts:
                self.parts.append(_new_part("1", "", numbered=False))
            self.parts[-1]["points"].append({"number": m.group(1), "text": m.group(2)})
            return
        m = SUBPOINT_RE.match(line)
        if m and self.parts and self.parts[-1]["points"] and line[0].islower():
            pt = self.parts[-1]["points"][-1]
            pt.setdefault("subpoints", []).append({"number": m.group(1), "text": m.group(2)})
            return
        # continuation paragraph
        if not self.parts:
            self.parts.append(_new_part("1", line, numbered=False))
            return
        part = self.parts[-1]
        target = part
        if part["points"]:
            target = part["points"][-1]
            if target.get("subpoints"):
                target = target["subpoints"][-1]
        target["text"] = (target["text"] + "\n" + line) if target["text"] else line

    def finish(self) -> list[dict]:
        for p in self.parts:
            if not p["points"]:
                del p["points"]
        return self.parts


def flatten_parts(parts: list[dict]) -> list[str]:
    out: list[str] = []
    for p in parts:
        if p.get("text"):
            out.append(p["text"])
        for pt in p.get("points", []):
            out.append(pt["text"])
            for sp in pt.get("subpoints", []):
                out.append(sp["text"])
    return out


def parse_lines(lines: list[Line]) -> ParseResult:
    res = ParseResult()
    stack: list[tuple[int, dict]] = []  # (level, node) for sections/chapters
    article: dict | None = None
    body: _Body | None = None
    top = _Body()  # content outside articles
    seen_structure = False
    in_annex: dict | None = None
    pending_title_for: dict | None = None
    accepted = _article_sequence(lines)
    i = 0

    def close_article():
        nonlocal article, body
        if article is not None and body is not None:
            article["parts"] = body.finish()
            if body.notes:
                article["notes"] = body.notes
            article["_raw"] = body.raw
            texts = flatten_parts(article["parts"])
            if not texts or (len(texts) == 1 and REPEALED_RE.search(texts[0]) and texts[0].startswith("(")):
                article["status"] = "repealed"
            elif REPEALED_RE.search(article.get("title", "")) and article.get("title", "").startswith("("):
                article["status"] = "repealed"
        article, body = None, None

    def attach(node: dict, level: int):
        while stack and stack[-1][0] >= level:
            stack.pop()
        (stack[-1][1]["children"] if stack else res.structure).append(node)
        stack.append((level, node))

    while i < len(lines):
        ln = lines[i]
        text = ln.text
        i += 1

        if in_annex is not None and res.article_count and not ln.table:
            h = unspace_heading(text)
            if (ln.heading and ARTICLE_RE.match(text)) or (
                (CHAPTER_RE.match(h) or SECTION_RE.match(h)) and _is_upper_title(h)
            ):
                in_annex = None  # an annex placed inside the act body; the body continues
        if in_annex is not None:
            if ANNEX_RE.match(text):
                in_annex = {"title": text, "text": []}
                res.annexes.append(in_annex)
            else:
                in_annex["text"].append(text)
            continue

        if pending_title_for is not None:
            node = pending_title_for
            pending_title_for = None
            if (
                not ARTICLE_RE.match(text) and not CHAPTER_RE.match(unspace_heading(text))
                and not SECTION_RE.match(unspace_heading(text)) and not ANNEX_RE.match(text)
                and not PART_RE.match(text) and not POINT_RE.match(text)
                and (node["kind"] != "article" or len(text) < 400)
                and (node["kind"] == "article" or _is_upper_title(text))
            ):
                node["title"] = text
                continue

        heading = unspace_heading(text)
        m = ARTICLE_RE.match(text) if not ln.table else None
        if m and (i - 1) not in accepted:
            m = None  # quoted article of another act (e.g. in final provisions)
            res.warnings.append(f"out-of-sequence article heading kept as text: {text[:60]}")
        if m:
            close_article()
            seen_structure = True
            number = accepted[i - 1]
            if number != m.group(1).replace("-", "."):
                res.warnings.append(f"article number repaired: {m.group(1)} -> {number}")
            article = {"kind": "article", "number": number, "title": m.group(2).strip()}
            body = _Body()
            res.article_count += 1
            (stack[-1][1]["children"] if stack else res.structure).append(article)
            if not article["title"]:
                pending_title_for = article
            continue

        m = CHAPTER_RE.match(heading) if not ln.table else None
        if m and (_is_upper_title(heading) or heading.startswith(("Глава", "Chapter", "Գլուխ"))):
            close_article()
            seen_structure = True
            node = {"kind": "chapter", "number": m.group(1), "title": m.group(2).strip(), "children": []}
            attach(node, 3)
            if not node["title"]:
                pending_title_for = node
            continue

        m = SECTION_RE.match(heading) if not ln.table else None
        if m and _is_upper_title(heading) or (m and heading.startswith(("Раздел", "Section", "Part", "Բաժին"))):
            close_article()
            seen_structure = True
            groups = [g for g in m.groups()]
            label = next((g for g in groups[0::2] if g), "")
            title = next((g for g in groups[1::2] if g is not None), "").strip()
            level = 1 if re.search(r"ՄԱՍ|ЧАСТЬ|PART", heading.split()[0] + " " + label) else 2
            if "ԵՆԹԱԲԱԺԻՆ" in heading or "ПОДРАЗДЕЛ" in heading:
                level = 2.5
            node = {"kind": "section", "number": label, "title": title, "children": []}
            attach(node, level)
            if not title:
                pending_title_for = node
            continue

        if ANNEX_RE.match(text) and (seen_structure or top.parts):
            close_article()
            in_annex = {"title": text, "text": []}
            res.annexes.append(in_annex)
            continue

        if body is not None:
            body.add(text)
        elif not seen_structure and not top.parts and not PART_RE.match(text) and not POINT_RE.match(text):
            res.preamble.append(text)
        elif not seen_structure:
            top.add(text)
        else:
            # text between a heading and the first article (chapter intro etc.)
            if stack:
                stack[-1][1].setdefault("intro", []).append(text)
            else:
                res.preamble.append(text)

    close_article()
    res.parts = top.finish()
    if top.notes:
        res.preamble.extend(top.notes)
    for a in res.annexes:
        a["text"] = "\n".join(a["text"])
    return res
