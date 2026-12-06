"""Step 11: editorial answers to frequent questions, written by the model from our base only.

    NVIDIA_API_KEY=... python3 -m scripts.faq.generate_answers --top 100 [--server http://localhost:3123]

For each question of faq/questions.json (in score order):
  1. norms and practice: the AI lawyer of the running app (/api/ask, step 06) retrieves the norms,
     answers and checks its citations; the verified addresses and the Court of Cassation positions
     it attached are the material of the editorial answer;
  2. the full texts of the cited articles (every part and point with its address) go to the model,
     which writes the answer in the handbook format (hy main text, ru and en translations with the
     glossary of step 07), citing only these addresses with verbatim quotes;
  3. automatic check (scripts/faq/verify.py, a copy of lib/ai/verify.ts): every address exists,
     the edition is in force, every quote is verbatim; every amount, percentage and term in days,
     months or years stated in the answer is found in a cited norm; markers [n] point to norms.
     One retry with the list of problems. Passed -> "auto_verified", otherwise "needs_fix" with
     the reasons.
Output: faq/answers/{id}.json; `related` is filled for all answers at the end (tree + shared norms).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from scripts.common import lang
from scripts import llm
from scripts.faq import footnotes, verify
from scripts.translate_acts import Glossary

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"
OUT = FAQ / "answers"
MAX_ARTICLES = 7
KNOWN_ERRORS = REPO / "lib" / "ai" / "prompts" / "known_errors.md"


def known_errors() -> str:
    """Prompt text of lib/ai/prompts/known_errors.md (scripts/verify/known_errors.py), empty if none."""
    try:
        md = KNOWN_ERRORS.read_text("utf-8")
    except OSError:
        return ""
    m = re.search(r"## Текст для промпта\s*```\n(.*?)\n```", md, re.S)
    text = m.group(1).strip() if m else ""
    return "" if text == "(пусто)" else "\n\n" + text

SYSTEM = """You write editorial answers for a legal reference service on the law of the Republic of Armenia, in the style of a practical handbook for lawyers, accountants and ordinary people. You answer ONE question using only the norms given in <norms> (texts of the edition in force) and, when given, the court positions in <practice>.

Rules:
- Rely only on <norms> and <practice>. Do not use knowledge of other countries' law, of earlier editions or of norms that are not given, even if you remember them. If the norms do not settle a point, say so in "caveats".
- "norms": every norm you rely on: "address" exactly as in the square brackets in <norms> (the most specific level: point rather than part, part rather than article), "quote": the words that carry the point copied character for character from the Armenian text after that address (one sentence or a clause; mark a gap with "…"), and "why": one sentence on what this norm establishes and why it applies here, in hy, ru and en.
- "short_answer": 1-3 sentences that answer the question at once.
- "full_answer": plain words, no bureaucratic language, 2-6 short paragraphs separated by a blank line. Every rule you state has, right after it, the address of the norm that supports it in double square brackets: [[218933:art27:p3]]. Never write numbers like [1]: numbering is done later. Put the marker at the statement this very norm says, not at a neighbouring one. Say who does what, by when, under which conditions.
- "steps": if the matter has a procedure, the steps in order, ONE step per list item, without a number in front (where to go, which documents, deadlines, state duties). Amounts, percentages and deadlines only if they are written in the given norms, with the [[address]] marker of that norm. Otherwise an empty list.
- "caveats": when the answer changes (status of the person, amount, dates, a special law), and what the given norms do not cover.
- "practice": the ids of the <practice> positions you relied on (like "P1"); mention them in the text only through their content, never as norms.
- Armenian is the main text; "ru" and "en" are faithful translations of it. Use the glossary terms below for the legal terms.
- Do not promise the outcome of a case.
- LANGUAGES: every "hy" field is in Armenian, every "ru" field in Russian, every "en" field in English. Never mix languages inside one field; only quotes of norms stay in Armenian.
Reply with JSON only:
{"short_answer": {"hy": "", "ru": "", "en": ""}, "full_answer": {"hy": "", "ru": "", "en": ""}, "steps": [{"hy": "", "ru": "", "en": ""}], "norms": [{"address": "", "quote": "", "why": {"hy": "", "ru": "", "en": ""}}], "practice": ["P1"], "caveats": [{"hy": "", "ru": "", "en": ""}]}"""

NUM_RE = re.compile(
    r"(\d[\d\s.,]*\d|\d)\s*(?:-?ր?դ\s*)?(%|տոկոս|դրամ|ՀՀ դրամ|ամսական|օրացուցային|աշխատանքային օր|օր|ամիս|տարի|շաբաթ|ժամ)"
)


def ask(server: str, question: str) -> dict | None:
    req = urllib.request.Request(
        f"{server}/api/ask",
        data=json.dumps({"question": question, "locale": "hy", "mode": "general"}).encode(),
        headers={"content-type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=900) as r:
            for line in r:
                e = json.loads(line)
                if e.get("t") == "done":
                    return e["answer"]
                if e.get("t") == "error":
                    return None
    except Exception as ex:  # noqa: BLE001
        print(f"    ask failed: {ex}", flush=True)
    return None


def article_for_model(act: dict, art: dict) -> str:
    base = f"{act['arlis_id']}:art{art['number']}"
    lines = [f"[{base}] {x}" for x in art.get("intro") or []]
    for p in art.get("parts") or []:
        lines.append(f"[{base}:p{p['number']}] {p.get('text', '')}")
        for pt in p.get("points") or []:
            sub = "".join(f" {s['number']}) {s.get('text', '')}" for s in pt.get("subpoints") or [])
            lines.append(f"[{base}:p{p['number']}:pt{pt['number']}] {pt.get('text', '')}{sub}")
    return f"{act['title']}, հոդված {art['number']}. {art.get('title') or ''}\n" + "\n".join(lines)


def material(answer: dict) -> tuple[str, list[str], str, list[dict]]:
    """Norm texts (cited articles), their addresses, practice block, practice refs."""
    seen, blocks, arts = set(), [], []
    for c in answer.get("citations", []):
        a = verify.parse_address(c["address"])
        if not a or not a[1]:
            continue
        key = (a[0], a[1])
        if key in seen or len(seen) >= MAX_ARTICLES:
            continue
        act = verify.load_act(a[0])
        art = verify.find_article(act.get("structure"), a[1]) if act else None
        if not art:
            continue
        seen.add(key)
        arts.append(f"{a[0]}:art{a[1]}")
        blocks.append(article_for_model(act, art))
    practice = answer.get("practice") or []
    prac = "\n\n".join(
        f"[{p['pid']}] Court of Cassation, {p.get('date') or ''}, case {p.get('caseNumber') or ''}, on {p['address']}\n"
        f"Position: {p['text']}\nQuote: «{p['quote']}»"
        for p in practice
    )
    return "\n\n".join(blocks), arts, prac, practice


def repair_quote(address: str, quote: str) -> str | None:
    """The exact span of the norm for a quote with a few one-letter slips (verify.repair_quote)."""
    a = verify.parse_address(address)
    act = verify.load_act(a[0]) if a else None
    text = verify.norm_text(act, a[1], a[2], a[3]) if act and a[1] else None
    return verify.repair_quote(quote, text) if text else None


UNIT_MAX = 700


def unit_text(address: str) -> str | None:
    """The whole text of a cited part or point, when it is short: the model's address is exact but
    its quote is not, so the norm's own words are shown instead (still checked like any quote)."""
    a = verify.parse_address(address)
    if not a or not a[2]:  # an article as a whole is too long to show as a quote
        return None
    act = verify.load_act(a[0])
    text = verify.norm_text(act, a[1], a[2], a[3]) if act else None
    if not text or len(text) > UNIT_MAX:
        return None
    return re.sub(r"\s+", " ", text).strip()


def hy_texts(ans: dict) -> list[str]:
    """Armenian texts in reading order: short answer, full answer, steps, caveats."""
    def hy(x):
        return x.get("hy", "") if isinstance(x, dict) else ""
    return [hy(ans.get("short_answer")), hy(ans.get("full_answer"))] + \
        [hy(x) for x in ans.get("steps") or []] + [hy(x) for x in ans.get("caveats") or []]


def problems(ans: dict, norm_texts: str, articles: list[str]) -> tuple[list[dict], list[str]]:
    """Kept norms and the list of problems found by the automatic check."""
    issues, kept = [], []
    for i, n in enumerate(ans.get("norms") or [], 1):
        # some models copy the address with its brackets from <norms>: "[233594:art15:p2]"
        addr = re.sub(r"[\[\]\s]", "", n.get("address") or "")
        quote = (n.get("quote") or "").strip()
        why = verify.check(addr, quote)
        if why == "quote":
            fixed = repair_quote(addr, quote) or unit_text(addr)
            if fixed and not verify.check(addr, fixed):
                quote, why = fixed, None
        if not why and not any(verify.addressWithin(addr, a) for a in articles):
            why = "not_in_material"
        if why:
            issues.append(f"norm [{i}] {addr}: {why}")
        else:
            kept.append({"address": addr, "quote": re.sub(r"\s+", " ", quote), "why": n.get("why") or {}, "n": i})
    if not kept:
        issues.append("no verified norm")
    full = (ans.get("full_answer") or {}).get("hy", "")
    # Footnotes carry the address of their norm (A2); an old-style [n] is read as the n-th norm.
    listed = [re.sub(r"[\[\]\s]", "", n.get("address") or "") for n in ans.get("norms") or [] if isinstance(n, dict)]
    marks = set(footnotes.addresses(footnotes.legacy_to_address(" ".join(hy_texts(ans)), listed)))
    good = {k["address"] for k in kept}
    bad = sorted(marks - good)
    if bad:
        issues.append(f"markers of norms that did not pass the check: {bad}")
    if good and not footnotes.addresses(footnotes.legacy_to_address(full, listed)):
        issues.append("full answer has no norm markers")
    # amounts, percentages and terms must be written in a cited norm
    cited_text = " ".join(
        verify.norm_text(verify.load_act(a[0]), a[1], a[2], a[3]) or ""
        for k in kept if (a := verify.parse_address(k["address"]))
    )
    hay = re.sub(r"\s", "", verify.normalize(cited_text))
    hy_text = " ".join([full, (ans.get("short_answer") or {}).get("hy", "")] +
                       [s.get("hy", "") for s in ans.get("steps") or [] if isinstance(s, dict)])
    for m in NUM_RE.finditer(hy_text):
        num = re.sub(r"[\s]", "", m.group(1)).rstrip(".,")
        if num and num not in hay:
            issues.append(f"amount or term not found in the cited norms: {m.group(0).strip()}")
    # Every language version in its own language (A1): Russian in "ru", English in "en", Armenian in "hy".
    norms_why = [n.get("why") for n in ans.get("norms") or [] if isinstance(n, dict)]
    wrong = lang.wrong_fields(ans, ["short_answer", "full_answer", "steps", "caveats"]) + \
        [f"norms.{x}" for x in lang.wrong_fields({"why": norms_why}, ["why"])]
    if wrong:
        issues.append(f"wrong language in: {', '.join(wrong[:8])}")
    return kept, issues


def trilingual(x) -> bool:
    return isinstance(x, dict) and all(isinstance(x.get(k), str) and x[k].strip() for k in ("hy", "ru", "en"))


STEP_NUM = re.compile(r"(?:^|(?<=\s))(\d{1,2})[.)](?=\s+\S)")


def split_steps(steps: list[dict]) -> list[dict]:
    """One step per item (B3): a step that holds "1. … 2. … 3. …" is split by its numbering, in every
    language alike; the list itself numbers the steps, so a leading number is dropped."""
    out = []
    for s in steps:
        parts = {}
        for lang in ("hy", "ru", "en"):
            text = (s.get(lang) or "").strip()
            # the numbers that continue the count 1, 2, 3 (or 2, 3 after an unnumbered first item);
            # "ст. 14." in between is not a step number
            nums = []
            for m in STEP_NUM.finditer(text):
                n = int(m.group(1))
                if (not nums and n in (1, 2)) or (nums and n == int(nums[-1].group(1)) + 1):
                    nums.append(m)
            seq = [int(m.group(1)) for m in nums]
            # "Do A. 2. Do B. 3. Do C": the first item may carry no number
            implicit = bool(nums) and seq[0] == 2 and text[: nums[0].start(1)].strip() != ""
            if len(nums) >= 2 and seq == list(range(seq[0], seq[0] + len(seq))) and seq[0] in (1, 2):
                cuts = ([0] if implicit else []) + [m.start(1) for m in nums] + [len(text)]
                parts[lang] = [text[a:b].strip() for a, b in zip(cuts, cuts[1:])]
            else:
                parts[lang] = [text]
        n = len(parts["hy"])
        if n > 1 and all(len(parts[l]) == n for l in ("ru", "en")):
            out += [{l: parts[l][i] for l in ("hy", "ru", "en")} for i in range(n)]
        else:
            out.append({l: (s.get(l) or "").strip() for l in ("hy", "ru", "en")})
    return [{l: re.sub(r"^\s*\d{1,2}[.)]\s*", "", x[l]) for l in x} for x in out]


def address_texts(ans: dict, kept: list[dict]) -> dict:
    """The answer's texts with footnotes as [[address]] of verified norms only (A2)."""
    listed = [re.sub(r"[\[\]\s]", "", n.get("address") or "") for n in ans.get("norms") or [] if isinstance(n, dict)]
    keep = {k["address"] for k in kept}

    def one(x: str) -> str:
        return footnotes.keep_markers(footnotes.legacy_to_address(x, listed), keep)

    def tri(x):
        return {k: one(x.get(k, "")) for k in ("hy", "ru", "en")} if isinstance(x, dict) else {"hy": "", "ru": "", "en": ""}

    return {
        "short_answer": tri(ans.get("short_answer")),
        "full_answer": tri(ans.get("full_answer")),
        "steps": split_steps([tri(s) for s in ans.get("steps") or [] if trilingual(s)]),
        "caveats": [tri(c) for c in ans.get("caveats") or [] if trilingual(c)],
    }


def texts_list(t: dict, lang: str) -> list[str]:
    return [t["short_answer"][lang], t["full_answer"][lang]] + [x[lang] for x in t["steps"]] + [x[lang] for x in t["caveats"]]


def put_texts(t: dict, lang: str, values: list[str]) -> None:
    t["short_answer"][lang], t["full_answer"][lang] = values[0], values[1]
    k = 2
    for x in t["steps"]:
        x[lang] = values[k]
        k += 1
    for x in t["caveats"]:
        x[lang] = values[k]
        k += 1


def check_footnotes(t: dict) -> tuple[list[dict] | None, list[dict]]:
    """Reviewer check of the Armenian footnotes; unsupported ones are removed in all three languages
    (in ru/en from the sentence with the same number, or wholly when the norm is left with no
    footnote in Armenian). Returns (verdicts or None, removed)."""
    hy = texts_list(t, "hy")
    new_hy, verdicts = footnotes.check(hy)
    if verdicts is None:
        return None, []
    removed = [v for v in verdicts if v["verdict"] == "no"]
    if not removed:
        return verdicts, []
    put_texts(t, "hy", new_hy)
    still = set(footnotes.addresses(" ".join(new_hy)))
    for lang in ("ru", "en"):
        vals = texts_list(t, lang)
        for v in removed:
            hs, ls = footnotes.sentences(hy[v["text"]]), footnotes.sentences(vals[v["text"]])
            i = hs.index(v["raw"]) if v["raw"] in hs else -1
            if len(hs) == len(ls) and i >= 0:
                vals[v["text"]] = footnotes.drop_claim(vals[v["text"]], ls[i], v["address"])
            elif v["address"] not in still:
                vals[v["text"]] = footnotes.keep_markers(vals[v["text"]], set(footnotes.addresses(vals[v["text"]])) - {v["address"]})
        put_texts(t, lang, vals)
    return verdicts, removed


def write_answer(q: dict, tree_path: list[str], ans: dict, kept: list[dict], issues: list[str],
                 practice_refs: list[dict], today: str, texts: dict | None = None,
                 verdicts: list[dict] | None = None) -> dict:
    t = texts or address_texts(ans, kept)
    by_addr = {}
    for k in kept:
        by_addr.setdefault(k["address"], k)
    # Norms in the order the reader meets their footnotes; a norm left with no footnote is dropped.
    marked = set(footnotes.addresses(" ".join(texts_list(t, "hy"))))
    order = [a for a in footnotes.norm_order(texts_list(t, "hy"), list(by_addr)) if a in marked]
    used = set(ans.get("practice") or [])
    pr = [{"source": "cassation", "id": p["href"].rsplit("/", 1)[-1], "position": p["text"],
           "address": p["address"], "date": p.get("date"), "case_number": p.get("caseNumber"),
           "quote": p.get("quote"), "used": p["pid"] in used}
          for p in practice_refs if p["pid"] in used or len(used) == 0]
    status = "auto_verified" if not issues and verdicts is not None else "needs_fix"
    if verdicts is None and not issues:
        issues = ["footnotes were not checked by the reviewer"]
    doc = {
        "id": q["id"],
        "tree_path": tree_path,
        "related": [],
        "question": q["question"],
        "topic": q["topic"],
        "score": q["score"],
        "short_answer": t["short_answer"],
        "full_answer": t["full_answer"],
        "steps": t["steps"],
        "norms": [{"address": a, "quote": by_addr[a]["quote"], "why": by_addr[a]["why"]} for a in order],
        "practice": pr[:4],
        "caveats": t["caveats"],
        # Both checks of A2: quotes are verbatim (always, or the norm is dropped) and the reviewer
        # confirmed every footnote's norm supports its sentence (None: reviewer not asked or failed).
        "checks": {
            "quotes": True,
            "footnotes": verdicts is not None,
            "footnotes_partial": sum(v["verdict"] == "partial" for v in verdicts or []),
        },
        "as_of": today,
        "status": status,
        "fix_reasons": issues,
        "generated_by": llm.MODEL,
        "reviewed_by": None,
        "translation": "ai_unofficial",
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{q['id']}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1), "utf-8")
    return doc


def generate(q: dict, tree_path: list[str], server: str, glossary_ru: Glossary, glossary_en: Glossary) -> str:
    today = date.today().isoformat()
    base = ask(server, q["question"]["hy"])
    if not base or not base.get("citations"):
        base = ask(server, q["question"]["ru"]) or base
    if not base or not base.get("citations"):
        doc = {"id": q["id"], "tree_path": tree_path, "related": [], "question": q["question"], "topic": q["topic"],
               "score": q["score"], "short_answer": None, "full_answer": None, "steps": [], "norms": [],
               "practice": [], "caveats": [], "as_of": today, "status": "needs_fix",
               "fix_reasons": ["no norms found in the base for this question"],
               "generated_by": llm.MODEL, "reviewed_by": None}
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f"{q['id']}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1), "utf-8")
        return "needs_fix (no norms)"
    norms, articles, prac, practice_refs = material(base)
    gl_ru = glossary_ru.for_text(norms)[:40]
    gl_en = glossary_en.for_text(norms)[:40]
    glossary = "\n\nGlossary (hy = ru):\n" + "\n".join(f"{h} = {t}" for h, t in gl_ru) + \
               "\n\nGlossary (hy = en):\n" + "\n".join(f"{h} = {t}" for h, t in gl_en)
    user = (f"Question (hy): {q['question']['hy']}\nQuestion (ru): {q['question']['ru']}\n\n"
            f"<norms>\n{norms}\n</norms>" + (f"\n\n<practice>\n{prac}\n</practice>" if prac else ""))
    prev = OUT / f"{q['id']}.json"
    remarks = []
    if prev.exists():  # remarks of the reviewer (scripts/verify/ai_content.py) on the earlier answer
        rv = json.loads(prev.read_text("utf-8")).get("review") or {}
        remarks = [i["text"] for i in rv.get("issues", []) if i.get("severity") in ("critical", "major")]
    if remarks:
        user += "\n\nA reviewing lawyer found these problems in an earlier answer to this question; avoid them:\n- " + \
            "\n- ".join(remarks)
    ans = llm.chat_json(SYSTEM + known_errors() + glossary, user, max_tokens=16000, effort="low")
    if not isinstance(ans, dict):
        ans = {}
    kept, issues = problems(ans, norms, articles)
    for _attempt in range(2):
        if not issues:
            break
        fix = (user + "\n\nYour previous answer:\n" + json.dumps(ans, ensure_ascii=False) +
               "\n\nThe automatic check found these problems; return the corrected full JSON:\n- " + "\n- ".join(issues) +
               "\nQuotes must be copied exactly from the text after the address; amounts and terms only as written in a cited norm." +
               ("\n" + lang.rule(strict=True) if any(i.startswith("wrong language") for i in issues) else ""))
        ans2 = llm.chat_json(SYSTEM + known_errors() + glossary, fix, max_tokens=16000, effort="low", temperature=0.3 + 0.2 * _attempt)
        if isinstance(ans2, dict):
            kept2, issues2 = problems(ans2, norms, articles)
            if len(issues2) <= len(issues):
                ans, kept, issues = ans2, kept2, issues2
    # Second check (A2): does the norm of each footnote support its sentence? The model gets one
    # chance to move or rewrite the footnotes the reviewer rejected; what is still rejected goes.
    texts = address_texts(ans, kept)
    verdicts, removed = check_footnotes(texts) if kept else (None, [])
    if removed and not issues:
        remarks = "\n- ".join(f"«{v['sentence'][:300]}» — footnote [[{v['address']}]]: {v['why']}" for v in removed)
        fix = (user + "\n\nYour previous answer:\n" + json.dumps(ans, ensure_ascii=False) +
               "\n\nA reviewer found footnotes whose norm does not say what the sentence says. Put each marker "
               "at the statement its norm supports, use another given norm, or drop the statement; return the full JSON:\n- " + remarks)
        ans2 = llm.chat_json(SYSTEM + known_errors() + glossary, fix, max_tokens=16000, effort="low", temperature=0.3)
        if isinstance(ans2, dict):
            kept2, issues2 = problems(ans2, norms, articles)
            if not issues2:
                texts2 = address_texts(ans2, kept2)
                verdicts2, removed2 = check_footnotes(texts2)
                if verdicts2 is not None and len(removed2) < len(removed):
                    ans, kept, texts, verdicts, removed = ans2, kept2, texts2, verdicts2, removed2
    if removed:
        issues = issues + [f"footnote not supported by its norm: [[{v['address']}]] «{v['sentence'][:120]}»" for v in removed]
    write_answer(q, tree_path, ans, kept, issues, practice_refs, today, texts, verdicts)
    if verdicts is None and not issues:
        return "needs_fix: footnotes were not checked by the reviewer"
    return "auto_verified" if not issues else f"needs_fix: {'; '.join(issues)[:200]}"


def tree_paths() -> dict[str, list[str]]:
    path = FAQ / "tree.json"
    if not path.exists():
        return {}
    out: dict[str, list[str]] = {}

    def walk(node, trail):
        for qid in node.get("questions", []):
            out[qid] = trail
        for ch in node.get("children", []):
            walk(ch, trail + [ch["id"]])

    for sp in json.loads(path.read_text("utf-8"))["spheres"]:
        walk(sp, [sp["id"]])
    return out


def fill_related() -> None:
    """related: siblings in the tree node first, then questions that cite the same articles."""
    paths = tree_paths()
    docs = {p.stem: json.loads(p.read_text("utf-8")) for p in OUT.glob("*.json")}
    by_node: dict[tuple, list[str]] = {}
    for qid, path in paths.items():
        by_node.setdefault(tuple(path), []).append(qid)
    arts = {qid: {":".join(n["address"].split(":")[:2]) for n in d.get("norms", [])} for qid, d in docs.items()}
    for qid, d in docs.items():
        if qid in paths:
            d["tree_path"] = paths[qid]  # the tree may have been rebuilt after the answer
        rel = [x for x in by_node.get(tuple(paths.get(qid, [])), []) if x != qid and x in docs][:3]
        shared = sorted((x for x in docs if x != qid and x not in rel and arts[qid] & arts[x]),
                        key=lambda x: -len(arts[qid] & arts[x]))
        rel += shared[: 5 - len(rel)]
        if len(rel) < 2:  # not yet written siblings are still worth showing (greyed in the UI)
            rel += [x for x in by_node.get(tuple(paths.get(qid, [])), []) if x != qid and x not in rel][: 2 - len(rel)]
        d["related"] = rel[:5]
        (OUT / f"{qid}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=100)
    ap.add_argument("--server", default="http://localhost:3123")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--redo", action="store_true", help="regenerate answers that exist")
    ap.add_argument("--only", nargs="*", help="question ids")
    args = ap.parse_args()
    qs = json.loads((FAQ / "questions.json").read_text("utf-8"))["questions"]
    todo = [q for q in qs if not args.only or q["id"] in args.only][: args.top]
    if not args.redo:
        todo = [q for q in todo if not (OUT / f"{q['id']}.json").exists()]
    paths = tree_paths()
    g_ru, g_en = Glossary("ru"), Glossary("en")
    print(f"{len(todo)} questions to answer", flush=True)

    def run(iq):
        i, q = iq
        try:
            res = generate(q, paths.get(q["id"], []), args.server, g_ru, g_en)
        except Exception as ex:  # noqa: BLE001
            res = f"error: {ex}"
        print(f"[{i + 1}/{len(todo)}] {q['id']}: {res}", flush=True)

    with ThreadPoolExecutor(args.workers) as ex:
        list(ex.map(run, enumerate(todo)))
    fill_related()
    docs = [json.loads(p.read_text("utf-8")) for p in OUT.glob("*.json")]
    ok = sum(d["status"] == "auto_verified" for d in docs)
    print(f"{len(docs)} answers, {ok} auto_verified, {len(docs) - ok} needs_fix")
    return 0


if __name__ == "__main__":
    sys.exit(main())
