"""Spot check of the AI translation against official Russian translations (step 07).

Takes articles of Armenian acts that have an official Russian translation, translates them with the
same pipeline as translate_acts.py (glossary, act numbers, number check) and compares with the
official text: word-level similarity, numbers and act numbers, glossary terms. Writes
docs/translation-check.md with the divergences.

Official translations are often of an older edition, so only articles whose official text has a
similar length are taken; a remaining divergence can still come from the edition, not the model.

    NVIDIA_API_KEY=... python3 scripts/translation_check.py [--n 20] [--seed 7]
"""

from __future__ import annotations

import argparse
import difflib
import json
import random
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_glossary import norm_hy, stem_re  # noqa: E402
from translate_acts import ACTS, Glossary, NUM, numbers_ok, requisites, translate_batch, units_of  # noqa: E402

import llm  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "translation-check.md"
REQ = re.compile(r"\b(?:HO|ՀՕ|ХО|SDO|ՍԴՈ)[-‐–]?\d+(?:[-‐–]?[NՆН])?")


def articles(nodes):
    for n in nodes:
        if n["kind"] == "article":
            yield n
        else:
            yield from articles(n.get("children") or [])


def flat(n) -> str:
    out = []
    for x in n.get("intro") or []:
        out.append(x)
    for p in n.get("parts") or []:
        out.append(p.get("text") or "")
        for pt in p.get("points") or []:
            out.append(pt.get("text") or "")
            for sp in pt.get("subpoints") or []:
                out.append(sp.get("text") or "")
    return "\n".join(x for x in out if x)


def words(text: str) -> list[str]:
    return re.findall(r"[\wЁё]+", text.lower())


def ru_has(term: str, text: str) -> bool:
    """A Russian term in any grammatical form: every word by its stem."""
    low = text.lower().replace("ё", "е")
    for w in words(term.replace("ё", "е")):
        if len(w) <= 3:
            continue
        stem = w[: max(4, len(w) - 3)]
        if stem not in low:
            return False
    return True


def candidates(acts: dict, rng: random.Random, n: int):
    pool = []
    for d in acts.values():
        tr = acts.get((d.get("translations") or {}).get("ru"))
        if d["lang"] != "hy" or not tr or not d.get("structure"):
            continue
        ru_by = {a.get("number"): a for a in articles(tr["structure"])}
        for a in articles(d["structure"]):
            r = ru_by.get(a.get("number"))
            if not r or a.get("status") == "repealed" or r.get("status") == "repealed":
                continue
            hy, ru = flat(a), flat(r)
            if not 300 <= len(hy) <= 2500 or not ru:
                continue
            # Russian text runs about as long as the Armenian one; far off means another edition.
            if not 0.75 <= len(ru) / len(hy) <= 1.35:
                continue
            if sorted(NUM.findall(requisites(hy))) != sorted(NUM.findall(ru)):
                continue
            pool.append((d, tr, a, r))
    # At most 3 articles from one act, so the sample covers several acts.
    rng.shuffle(pool)
    out, per = [], {}
    for x in pool:
        k = x[0]["arlis_id"]
        if per.get(k, 0) < 3:
            out.append(x)
            per[k] = per.get(k, 0) + 1
        if len(out) == n:
            break
    return out


def diff_examples(ai: str, off: str, limit: int = 3) -> list[tuple[str, str]]:
    """Fragments where the AI translation and the official text use different words."""
    a, b = words(ai), words(off)
    sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    out = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal" or max(i2 - i1, j2 - j1) < 2:
            continue
        lo_a, lo_b = max(0, i1 - 2), max(0, j1 - 2)
        out.append((" ".join(a[lo_a:i2 + 2]), " ".join(b[lo_b:j2 + 2])))
    out.sort(key=lambda x: -len(x[0]) - len(x[1]))
    return out[:limit]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    acts = {}
    for p in ACTS.glob("*.json"):
        d = json.loads(p.read_text("utf-8"))
        acts[d["arlis_id"]] = d
    glossary = Glossary("ru")
    sample = candidates(acts, random.Random(args.seed), args.n)
    print(f"sample: {len(sample)} articles, glossary terms: {len(glossary.terms)}", file=sys.stderr)

    rows = []
    for d, tr, a, r in sample:
        unit = next(u for u in units_of({"structure": [a]}) if u["key"].startswith("art"))
        got = translate_batch([unit], "ru", glossary).get(unit["key"])
        hy, off = flat(a), flat(r)
        row = {"act": d, "tr": tr, "art": a.get("number"), "hy": hy, "off": off}
        if not got:
            row["failed"] = True
            rows.append(row)
            print(f"{d['arlis_id']} art{row['art']}: failed", file=sys.stderr)
            continue
        title_path = next(p for p, _ in unit["items"] if p.endswith("/title"))
        ai = "\n".join(t for p, t in got["paths"].items() if p != title_path)
        row["ai"] = ai
        row["sim"] = difflib.SequenceMatcher(a=words(ai), b=words(off), autojunk=False).ratio()
        row["numbers"] = numbers_ok(requisites(hy), ai)
        row["req_src"] = len(REQ.findall(hy))
        row["req_ai"] = len(REQ.findall(ai))
        hay = norm_hy(hy)
        terms = [(h, t) for _, h, t in glossary.terms if stem_re(h).search(hay)]
        row["terms"] = [(h, t, ru_has(t, ai), ru_has(t, off)) for h, t in terms]
        row["diffs"] = diff_examples(ai, off)
        rows.append(row)
        print(f"{d['arlis_id']} art{row['art']}: sim {row['sim']:.2f}, terms {len(terms)}", file=sys.stderr)

    ok = [r for r in rows if not r.get("failed")]
    n_terms = sum(len(r["terms"]) for r in ok)
    ai_terms = sum(1 for r in ok for t in r["terms"] if t[2])
    off_terms = sum(1 for r in ok for t in r["terms"] if t[3])
    both = sum(1 for r in ok for t in r["terms"] if t[2] and t[3])
    avg = sum(r["sim"] for r in ok) / len(ok) if ok else 0

    L = []
    L.append("# Выборочная проверка ИИ-перевода против официального (шаг 07)\n")
    L.append(f"Модель: `{llm.MODEL}`. Глоссарий: {len(glossary.terms)} терминов hy→ru. "
             f"Выборка: {len(rows)} статей из {len({r['act']['arlis_id'] for r in rows})} актов, "
             f"у которых есть официальный русский перевод (seed {args.seed}).\n")
    L.append("Берутся статьи, у которых официальный текст близок по длине к армянскому и числа совпадают: "
             "официальные переводы часто сделаны с прежней редакции, и сравнивать их с другой редакцией "
             "бессмысленно. Часть расхождений всё равно может идти от редакции, а не от модели.\n")
    L.append("Повторить: `NVIDIA_API_KEY=... python3 scripts/translation_check.py`.\n")
    L.append("## Итог\n")
    L.append(f"- Переведено: {len(ok)} из {len(rows)} статей "
             f"(не прошли проверку чисел и не переведены: {len(rows) - len(ok)}).")
    L.append(f"- Числа, даты и суммы совпадают с оригиналом: {sum(r['numbers'] for r in ok)} из {len(ok)}.")
    L.append(f"- Номера актов (ՀՕ-…-Ն → HO-…-N): в оригинале {sum(r['req_src'] for r in ok)}, "
             f"в переводе {sum(r['req_ai'] for r in ok)}.")
    if n_terms:
        L.append(f"- Термины глоссария в этих статьях: {n_terms}. В ИИ-переводе использован термин глоссария: "
                 f"{ai_terms} ({ai_terms / n_terms:.0%}); в официальном переводе тот же термин: "
                 f"{off_terms} ({off_terms / n_terms:.0%}); в обоих: {both}.")
    L.append(f"- Совпадение слов с официальным переводом (difflib, 0–1): среднее {avg:.2f}, "
             f"минимум {min((r['sim'] for r in ok), default=0):.2f}, "
             f"максимум {max((r['sim'] for r in ok), default=0):.2f}. "
             "Это мера близости формулировок, а не правильности: синоним или другой порядок слов снижают её.\n")

    L.append("## Статьи\n")
    L.append("| Акт | Статья | Совпадение слов | Числа | Термины: ИИ / офиц. / всего |")
    L.append("|---|---|---|---|---|")
    for r in rows:
        d = r["act"]
        name = f"[{d['number'] or d['arlis_id']}](https://www.arlis.am/hy/acts/{d['arlis_id']})"
        if r.get("failed"):
            L.append(f"| {name} | {r['art']} | не переведена | — | — |")
            continue
        t = r["terms"]
        L.append(f"| {name} | {r['art']} | {r['sim']:.2f} | {'да' if r['numbers'] else 'нет'} | "
                 f"{sum(x[2] for x in t)} / {sum(x[3] for x in t)} / {len(t)} |")

    L.append("\n## Примеры расхождений\n")
    L.append("Три статьи с наименьшим совпадением слов: начало текста и фрагменты, где формулировки расходятся.\n")
    for r in sorted(ok, key=lambda r: r["sim"])[:3]:
        d = r["act"]
        L.append(f"### {d['title'][:90]}, статья {r['art']} (совпадение {r['sim']:.2f})\n")
        L.append(f"- Оригинал: {r['hy'][:300]}…")
        L.append(f"- ИИ: {r['ai'][:300]}…")
        L.append(f"- Официальный: {r['off'][:300]}…\n")
        for a_, b_ in r["diffs"]:
            L.append(f"  - ИИ «…{a_}…» — офиц. «…{b_}…»")
        L.append("")

    mism = [(r, x) for r in ok for x in r["terms"] if x[3] and not x[2]]
    other = [(r, x) for r in ok for x in r["terms"] if x[2] and not x[3]]
    L.append("## Термины\n")
    L.append("Официальный перевод использует термин глоссария, а ИИ — нет:\n")
    L.extend(f"- {x[0]} = {x[1]} ({r['act']['number']}, ст. {r['art']})" for r, x in mism[:15]) if mism else L.append("- нет\n")
    L.append("\nИИ использует термин глоссария, а официальный перевод — другое слово "
             "(глоссарий собран по заголовкам, в тексте статей официальный перевод бывает другим):\n")
    L.extend(f"- {x[0]} = {x[1]} ({r['act']['number']}, ст. {r['art']})" for r, x in other[:15]) if other else L.append("- нет")
    L.append("")
    OUT.write_text("\n".join(L) + "\n", "utf-8")
    print(f"report: {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
