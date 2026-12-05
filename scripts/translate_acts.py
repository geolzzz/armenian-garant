"""AI translation of acts (step 07), article by article, keeping the structure and numbering.

- Only acts without an official translation into the target language (unless --act is given):
  an official ARLIS translation is always shown instead of an AI one.
- Requisites are not left to the model: act numbers are put into the form the official
  translations use (ՀՕ-239-Ն -> HO-239-N, ՍԴՈ -> SDO) before the text is sent.
- The glossary (glossary/terms.json) terms found in each batch go to the model with the
  instruction to use them.
- Every article is cached by a hash of its text, target language and model: a rerun translates
  only articles that changed. Numbers are checked: every number of the source must appear in
  the translation, otherwise the article is retried alone and, failing that, flagged.

    python scripts/translate_acts.py --lang ru [--act 232729] [--limit 3] [--workers 4]

Writes data/processed/translations/{arlis_id}.{lang}.json and copies it to
public/data/translations/ (the prototype's working set). Needs a model (scripts/llm.py).
"""

from __future__ import annotations

import argparse
import copy
import datetime as dt
import hashlib
import json
import re
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import llm  # noqa: E402
from build_glossary import norm_hy, stem_re  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ACTS = ROOT / "public" / "data" / "acts"
OUT = ROOT / "data" / "processed" / "translations"
PUBLIC = ROOT / "public" / "data" / "translations"
CACHE = OUT / "cache"
GLOSSARY = ROOT / "glossary" / "terms.json"
BATCH_CHARS = 5000
MAX_TERMS = 60

LANG_NAME = {"ru": "Russian", "en": "English"}

SYSTEM = """You translate the official text of Armenian legislation into {lang} for lawyers.

You get JSON {{"items": [{{"id": "...", "text": "..."}}]}}: titles, paragraphs, points and notes of one act. Translate every item and reply with JSON only, in the same form and order, with the same ids: {{"items": [{{"id": "...", "text": "..."}}]}}.

Rules:
- Translate faithfully and completely, in the established legal style of {lang}; do not summarise, explain, add or drop anything.
- Use the glossary terms given below wherever the Armenian term occurs, in the right grammatical form.
- Keep every number, date, amount, percentage and reference exactly as in the source, written with digits as there (5-օրյա -> "5-дневный" / "5-day", not words). Act numbers are already in their accepted form (e.g. HO-239-N, SDO-1234): copy them unchanged.
- References to articles, parts and points of laws: translate the words, keep the numbers ("ՀՀ" is "RA" / "РА").
- Notes in parentheses about amendments (e.g. "փոփ." amended, "խմբ." edited, "լրաց." supplemented, "ուժը կորցրել է" repealed) are translated too.
- An empty text stays empty.{glossary}"""


def requisites(text: str) -> str:
    """Act numbers in the form the official translations use."""
    text = re.sub(r"ՀՕ[-‐–]", "HO-", text)
    text = re.sub(r"ՍԴՈ[-‐–]?", "SDO-", text)
    text = re.sub(r"(?<=\d)[-‐–]Ն\b", "-N", text)
    text = re.sub(r"(?<=\d)Ն\b", "N", text)
    return text


# Letters of subpoints ("ա)", "«բ» ենթակետ", "«ա»-«դ»") as the official ARLIS translations
# write them. Russian: the alphabet without з, й, ё and the signs (2 474 pairs of an act and its
# official Russian translation agree up to ժ = л; the rest follows the same order). English: a, b, c.
HY_LETTERS = "աբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆ"
LABEL_LETTERS = {
    "ru": dict(zip(HY_LETTERS, "абвгдежиклмнопрстуфхцчшщэюя")),
    "en": dict(zip(HY_LETTERS, "abcdefghijklmnopqrstuvwxyz")),
}
_HY = "\u0561-\u0586"
QUOTED_LABELS = re.compile(rf"«([{_HY}]{{1,2}}\d*(?:\s*[-–,]\s*[{_HY}]{{1,2}}\d*)*)»")
LINE_LABEL = re.compile(rf"(^|\n)([{_HY}]{{1,2}}\d*)\)")


def label(s: str, lang: str) -> str:
    """One label: "ա" -> "а", "թ1" -> "к1"; left as it is if a letter has no counterpart."""
    m = LABEL_LETTERS[lang]
    return "".join(m.get(c, c) for c in s) if all(c in m or c.isdigit() for c in s) else s


def labels(text: str, lang: str) -> str:
    """Subpoint letters in references and at the start of a line, before the text goes to the model."""
    text = QUOTED_LABELS.sub(lambda x: "«" + re.sub(rf"[{_HY}]{{1,2}}\d*", lambda y: label(y.group(0), lang), x.group(1)) + "»", text)
    return LINE_LABEL.sub(lambda x: x.group(1) + label(x.group(2), lang) + ")", text)


NUM = re.compile(r"\d+(?:[.,]\d+)*")
# Letters of a script that must not be in a Russian or English translation: Armenian (a phrase
# left untranslated) and scripts the models slip into (Arabic, Greek, CJK). Latin stays allowed
# (act numbers HO-239-N). The same rule as scriptKept in lib/ai/translate-rules.ts.
FOREIGN = re.compile(r"[\u0531-\u0587\u0370-\u03FF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF]")


def script_ok(dst: str) -> bool:
    return not FOREIGN.search(dst)


def numbers_ok(src: str, dst: str) -> bool:
    want = NUM.findall(src)
    have = NUM.findall(dst)
    pool = list(have)
    for n in want:
        if n in pool:
            pool.remove(n)
        elif n.replace(",", ".") in pool:
            pool.remove(n.replace(",", "."))
        else:
            return False
    return True


# --- units: the translatable strings of an act, grouped by article ---------------------------

def units_of(act: dict) -> list[dict]:
    """One unit per article (and one for the act's own title, preamble and body without articles)."""
    units = []
    head = {"key": "head", "items": []}
    head["items"].append(("title", act.get("title") or ""))
    for i, x in enumerate(act.get("preamble") or []):
        head["items"].append((f"preamble/{i}", x))
    for i, p in enumerate(act.get("parts") or []):
        add_part(head["items"], f"parts/{i}", p)
    for i, a in enumerate(act.get("annexes") or []):
        head["items"].append((f"annexes/{i}/title", a.get("title") or ""))
        head["items"].append((f"annexes/{i}/text", a.get("text") or ""))
    units.append(head)

    def walk(nodes, path):
        for i, n in enumerate(nodes):
            p = f"{path}/{i}"
            if n["kind"] == "article":
                u = {"key": f"art{n.get('number')}", "items": []}
                add_node(u["items"], p, n)
                units.append(u)
            else:
                u = {"key": f"{n['kind']}{n.get('number')}:{p}", "items": []}
                u["items"].append((f"{p}/title", n.get("title") or ""))
                for j, x in enumerate(n.get("notes") or []):
                    u["items"].append((f"{p}/notes/{j}", x))
                units.append(u)
                walk(n.get("children") or [], f"{p}/children")

    walk(act.get("structure") or [], "structure")
    for u in units:
        u["items"] = [(k, v) for k, v in u["items"] if v and v.strip()]
        u["text"] = "\n".join(v for _, v in u["items"])
    return [u for u in units if u["items"]]


def add_part(items, path, p):
    items.append((f"{path}/text", p.get("text") or ""))
    for j, pt in enumerate(p.get("points") or []):
        items.append((f"{path}/points/{j}/text", pt.get("text") or ""))
        for k, sp in enumerate(pt.get("subpoints") or []):
            items.append((f"{path}/points/{j}/subpoints/{k}/text", sp.get("text") or ""))


def add_node(items, path, n):
    items.append((f"{path}/title", n.get("title") or ""))
    for j, x in enumerate(n.get("intro") or []):
        items.append((f"{path}/intro/{j}", x))
    for j, p in enumerate(n.get("parts") or []):
        add_part(items, f"{path}/parts/{j}", p)
    for j, x in enumerate(n.get("notes") or []):
        items.append((f"{path}/notes/{j}", x))


def set_path(obj, path: str, value: str):
    keys = path.split("/")
    for k in keys[:-1]:
        obj = obj[int(k)] if k.isdigit() else obj[k]
    last = keys[-1]
    if last.isdigit():
        obj[int(last)] = value
    else:
        obj[last] = value


# --- glossary ---------------------------------------------------------------------------------

def usable(t: dict, lang: str) -> bool:
    """usableFor in lib/ai/translate-rules.ts for hy -> lang: a review reason shuts a term out
    only of the directions it concerns (en_ai: English, ru_variants: Russian)."""
    review = t.get("review")
    if review is None:
        return not t.get("disputed")
    return not any(r == "not_in_source" or (r == "en_ai" and lang == "en") or (r == "ru_variants" and lang == "ru")
                   or r not in ("not_in_source", "en_ai", "ru_variants") for r in review)


class Glossary:
    def __init__(self, lang: str):
        self.terms = []
        if GLOSSARY.exists():
            data = json.loads(GLOSSARY.read_text("utf-8"))
            for t in data["terms"]:
                target = t.get(lang)
                if target and usable(t, lang):
                    self.terms.append((stem_re(t["hy"]), t["hy"], target))
        # Longer terms first: "աշխատանքային պայմանագրի լուծում" before "աշխատանքային պայմանագիր".
        self.terms.sort(key=lambda x: -len(x[1]))

    def for_text(self, text: str) -> list[tuple[str, str]]:
        hay = norm_hy(text)
        out = []
        for rx, hy, target in self.terms:
            if rx.search(hay):
                out.append((hy, target))
                if len(out) >= MAX_TERMS:
                    break
        return out


# --- translation ------------------------------------------------------------------------------

def unit_hash(unit, lang) -> str:
    return hashlib.sha256(json.dumps([llm.MODEL, lang, unit["items"]], ensure_ascii=False).encode()).hexdigest()


def translate_batch(units, lang, glossary, temperature: float = 0.2) -> dict[str, dict]:
    """{unit key: {path: translated text}} for the units whose translation passed the checks."""
    items = []
    for ui, u in enumerate(units):
        for ii, (_, text) in enumerate(u["items"]):
            items.append({"id": f"{ui}.{ii}", "text": labels(requisites(text), lang)})
    terms = glossary.for_text("\n".join(u["text"] for u in units))
    gl = ("\n\nGlossary (Armenian = " + LANG_NAME[lang] + "):\n" + "\n".join(f"{h} = {t}" for h, t in terms)) if terms else ""
    res = llm.chat_json(SYSTEM.format(lang=LANG_NAME[lang], glossary=gl),
                        json.dumps({"items": items}, ensure_ascii=False), max_tokens=16000,
                        temperature=temperature)
    got = {}
    for x in (res or {}).get("items", []) if isinstance(res, dict) else []:
        if isinstance(x, dict) and isinstance(x.get("id"), str) and isinstance(x.get("text"), str):
            got[x["id"]] = x["text"].strip()
    out = {}
    for ui, u in enumerate(units):
        tr = {}
        ok = True
        for ii, (path, text) in enumerate(u["items"]):
            t = got.get(f"{ui}.{ii}")
            if not t or not numbers_ok(labels(requisites(text), lang), t) or not script_ok(t):
                ok = False
                break
            tr[path] = t
        if ok:
            out[u["key"]] = {"paths": tr, "terms": [h for h, _ in terms if stem_re(h).search(norm_hy(u["text"]))]}
    return out


def relabel(act: dict, lang: str) -> None:
    """Subpoint numbers of the translation in the target alphabet, as in the official translations."""
    def parts(ps):
        for p in ps or []:
            for pt in p.get("points") or []:
                for sp in pt.get("subpoints") or []:
                    if sp.get("number"):
                        sp["number"] = label(sp["number"], lang)

    def walk(nodes):
        for n in nodes or []:
            parts(n.get("parts"))
            walk(n.get("children"))

    parts(act.get("parts"))
    walk(act.get("structure"))


def batches(units):
    cur, size = [], 0
    for u in units:
        n = len(u["text"])
        if cur and size + n > BATCH_CHARS:
            yield cur
            cur, size = [], 0
        cur.append(u)
        size += n
    if cur:
        yield cur


def translate_act(act: dict, lang: str, glossary: Glossary, workers: int) -> dict:
    units = units_of(act)
    cache_dir = CACHE / lang
    cache_dir.mkdir(parents=True, exist_ok=True)
    done, todo = {}, []
    for u in units:
        h = unit_hash(u, lang)
        u["hash"] = h
        p = cache_dir / f"{h}.json"
        if p.exists():
            done[u["key"]] = json.loads(p.read_text("utf-8"))
        else:
            todo.append(u)

    def run(batch):
        res = translate_batch(batch, lang, glossary)
        # A unit that failed in a batch is tried alone, then alone at another temperature: replies
        # are cached by the full request, so only a different request gives a new attempt.
        for u in batch:
            if u["key"] not in res and len(batch) > 1:
                res.update(translate_batch([u], lang, glossary))
            if u["key"] not in res:
                res.update(translate_batch([u], lang, glossary, temperature=0.6))
        return batch, res

    failed = []
    with ThreadPoolExecutor(workers) as ex:
        for batch, res in ex.map(run, list(batches(todo))):
            for u in batch:
                if u["key"] in res:
                    (cache_dir / f"{u['hash']}.json").write_text(json.dumps(res[u["key"]], ensure_ascii=False), "utf-8")
                    done[u["key"]] = res[u["key"]]
                else:
                    failed.append(u["key"])

    out = copy.deepcopy(act)
    terms_used = set()
    for u in units:
        tr = done.get(u["key"])
        if not tr:
            continue
        terms_used.update(tr.get("terms", []))
        for path, text in tr["paths"].items():
            set_path(out, path, text)
    relabel(out, lang)
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out.update({
        "lang": lang,
        "original_id": act["arlis_id"],
        "translations": {},
        "translation_official": False,
        "translation_outdated": False,
        "ai_translation": {
            "model": llm.MODEL,
            "translated_at": now,
            "source_fetched_at": act.get("fetched_at"),
            "glossary_terms": len(terms_used),
            "units": len(units),
            "untranslated": failed,
        },
    })
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", choices=["ru", "en"], default="ru")
    ap.add_argument("--act", type=int, action="append", default=[])
    ap.add_argument("--limit", type=int, default=0, help="translate only the N smallest acts")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    acts = {}
    for p in ACTS.glob("*.json"):
        d = json.loads(p.read_text("utf-8"))
        acts[d["arlis_id"]] = d
    if args.act:
        todo = [acts[i] for i in args.act]
    else:
        todo = [d for d in acts.values() if d["lang"] == "hy"
                and (d.get("translations") or {}).get(args.lang) not in acts]
        todo.sort(key=lambda d: len(json.dumps(d, ensure_ascii=False)))
        if args.limit:
            todo = todo[: args.limit]
    glossary = Glossary(args.lang)
    print(f"acts: {len(todo)}, glossary terms: {len(glossary.terms)}", file=sys.stderr)
    OUT.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for d in todo:
        res = translate_act(d, args.lang, glossary, args.workers)
        name = f"{d['arlis_id']}.{args.lang}.json"
        (OUT / name).write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", "utf-8")
        shutil.copyfile(OUT / name, PUBLIC / name)
        info = res["ai_translation"]
        print(f"{d['arlis_id']} {d['title'][:50]}: {info['units'] - len(info['untranslated'])}/{info['units']} units, "
              f"{info['glossary_terms']} glossary terms", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
