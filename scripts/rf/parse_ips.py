"""Parse a consolidated text of ips.pravo.gov.ru (HTML) into our act format (step 16).

The page is one <p> per paragraph: headings (class "H": "Раздел I.", "Глава 13.", "Статья 81.
Title", "(Статья утратила силу - …)"), plain paragraphs, and notes (classes A, C, F, I, P:
"(В редакции …)", "(Часть с 01.03.2027 в редакции …)", "(Дополнение статьей - …)"). Inline
notes are <span class="mark">. Superscript article numbers are <span class="W9">1</span>:
"Статья 19<sup>1</sup>" is article "19.1".

A Russian article's parts are its unnumbered paragraphs ("часть первая, вторая…"), counted from
1; "1)" opens a point of the last part, "а)" a subpoint of the last point. The address of a norm is
rf:{nd}:art{N}:p{N}:pt{N}, nd the IPS document number without its "1000000000" prefix.
"""

from __future__ import annotations

import html as htmlmod
import re

P = re.compile(r"<p([^>]*)>(.*?)</p>", re.S)
SUP = re.compile(r'(\d)\s*<span class="W9">\s*(\d+)\s*</span>')
MARK = re.compile(r'<span class="mark">(.*?)</span>', re.S)
TAG = re.compile(r"<[^>]+>")
ARTICLE = re.compile(r"^Статья\s+(\d+(?:\.\d+)*)\.?\s*(.*)$")
NODE = re.compile(r"^(Раздел|Подраздел|Глава|§|Параграф)\s*([\dIVXLC]+(?:\.\d+)*)\.?\s*(.*)$")
POINT = re.compile(r"^(\d+(?:\.\d+)*)\)\s*(.*)$", re.S)
NUMBERED = re.compile(r"^(\d+(?:\.\d+)*)\.\s+(\S.*)$", re.S)
SUBPOINT = re.compile(r"^([а-я](?:\.\d+)?)\)\s*(.*)$", re.S)
REPEALED = re.compile(r"^\((?:Статья|Глава|Раздел) утратила? силу", re.I)
KIND = {"Раздел": "section", "Подраздел": "section", "Глава": "chapter", "§": "chapter", "Параграф": "chapter"}
NOTE_CLASSES = {"A", "C", "F", "I", "P"}


# "(В редакции федеральных законов от … № 90-ФЗ, от … № 144-ФЗ)" left at the end of a paragraph
TRAIL = re.compile(r"\s*(\((?:В редакции|Дополнен|Утратил|Исключ|Признан)[^()]*(?:\([^()]*\)[^()]*)*\))\s*$")


def text_of(raw: str) -> tuple[str, list[str]]:
    raw = SUP.sub(r"\1.\2", raw)
    notes = [clean(m) for m in MARK.findall(raw)]
    body = clean(MARK.sub(" ", raw))
    while (m := TRAIL.search(body)) and m.start() > 0:
        notes.append(m[1])
        body = body[:m.start()].rstrip()
    return body, [n for n in notes if n]


def clean(raw: str) -> str:
    return re.sub(r"\s+", " ", htmlmod.unescape(TAG.sub("", raw))).replace("\xa0", " ").strip()


def parse(page: str) -> dict:
    body = page[page.find("<body"):]
    title = clean(re.search(r"<title>(.*?)</title>", page, re.S)[1]) if "<title>" in page else ""
    structure: list[dict] = []
    stack: list[dict] = []  # open sections/chapters
    art: dict | None = None
    preamble: list[str] = []
    name = ""
    for attrs, raw in P.findall(body):
        cls = (re.search(r'class="([^"]*)"', attrs) or [None, ""])[1]
        text, marks = text_of(raw)
        if not text:
            continue
        if cls == "Z":
            name = text
            continue
        if cls == "H":
            m, n = ARTICLE.match(text), NODE.match(text)
            if m:
                art = {"kind": "article", "number": m[1], "title": m[2].strip(), "children": [], "intro": [],
                       "notes": marks, "parts": []}
                (stack[-1]["children"] if stack else structure).append(art)
            elif n:
                node = {"kind": KIND[n[1]], "number": n[2], "title": n[3].strip(), "children": []}
                level = 0 if n[1] in ("Раздел",) else 1 if n[1] == "Подраздел" else 2 if n[1] == "Глава" else 3
                node["_level"] = level
                while stack and stack[-1]["_level"] >= level:
                    stack.pop()
                (stack[-1]["children"] if stack else structure).append(node)
                stack.append(node)
                art = None
            elif art is not None and REPEALED.match(text):
                art["status"] = "repealed"
                art["notes"].append(text)
            elif art is not None:
                art["notes"].append(text)
            continue
        if cls in NOTE_CLASSES or (text.startswith("(") and text.endswith(")") and re.match(r"^\((?:В редакции|Часть|Абзац|Пункт|Подпункт|Дополнение|Утратил|Исключ|Статья|Наименование)", text)):
            if art is not None:
                art["notes"].append(text)
            continue
        if cls == "T" and (n := NODE.match(text)):
            node = {"kind": KIND[n[1]], "number": n[2], "title": n[3].strip(), "children": [],
                    "_level": 0 if n[1] == "Раздел" else 1}
            while stack and stack[-1]["_level"] >= node["_level"]:
                stack.pop()
            (stack[-1]["children"] if stack else structure).append(node)
            stack.append(node)
            art = None
            continue
        if cls == "T" or cls == "Y":
            continue
        if art is None:
            if not structure:
                preamble.append(text)
            continue
        art["notes"].extend(marks)
        pm, sm, nm = POINT.match(text), SUBPOINT.match(text), NUMBERED.match(text)
        parts = art["parts"]
        last = parts[-1] if parts else None
        tail = ((last["points"][-1]["text"] if last and last["points"] else last["text"]) if last else "").rstrip()
        if pm and parts:
            last["points"].append({"number": pm[1], "text": pm[2].strip(), "subpoints": []})
        elif sm and parts and last["points"]:
            last["points"][-1]["subpoints"].append({"number": sm[1], "text": sm[2].strip()})
        elif nm:
            # Civil Code style: "1. …", "2. …" are the article's numbered paragraphs (пункты)
            parts.append({"number": nm[1], "text": nm[2].strip(), "numbered": True, "points": []})
        elif last and (re.match(r"^[а-яё]", text) and tail.endswith((":", ";"))
                       or last.get("numbered") and not last["points"]):
            # an indent of the same part: a list without numbers ("для:" … "лиц …;") or a further
            # paragraph of a numbered пункт
            last["text"] += "\n" + text
        else:
            parts.append({"number": str(len(parts) + 1), "text": text, "numbered": False, "points": []})

    def tidy(nodes):
        for x in nodes:
            x.pop("_level", None)
            tidy(x.get("children") or [])
            if x["kind"] == "article":
                x["status"] = x.get("status") or ("repealed" if not x["parts"] else "active")
                if len(x["parts"]) == 1 and not x["parts"][0]["points"]:
                    x["parts"][0]["numbered"] = False
    tidy(structure)
    return {"title": name or title, "page_title": title, "preamble": preamble, "structure": structure}


def articles(nodes):
    for n in nodes or []:
        if n["kind"] == "article":
            yield n
        else:
            yield from articles(n.get("children"))
