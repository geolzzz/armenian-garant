"""Step 16: 20 test comparisons on questions relocants ask (scripts/compare/test_articles.json).

Each Armenian article goes through the site's check (POST /api/compare-rf). A comparison passes
when it has at least one difference and every difference is backed by a quote on the Armenian
side and on the Russian side (the server has already checked each quote word for word and had a
second model confirm it supports its row). Writes reports/rf_compare_tests.md and .json.

    python3 -m scripts.compare.test_compare --server http://localhost:3130 [--lang ru]
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from scripts.compare.faq_rf import compare

REPO = Path(__file__).resolve().parents[2]
TESTS = REPO / "scripts" / "compare" / "test_articles.json"
REPORT = REPO / "reports" / "rf_compare_tests"
CURRENT = {51: 227661, 29: 233594, 991: 218832, 109017: 230455, 863: 218933}


def short(address: str) -> str:
    rest = address.split(":art", 1)[1].split(":")
    out = f"ст. {rest[0]}"
    for x in rest[1:]:
        out += f", ч. {x[1:]}" if x.startswith("p") and not x.startswith("pt") else f", п. {x[2:]}"
    return out


def verdict(res: dict | None) -> tuple[bool, str]:
    if not res:
        return False, "сервер не ответил"
    if res.get("status") != "ok":
        return False, f"статус {res.get('status')}"
    diffs = res.get("differences") or []
    if not diffs:
        return False, "нет различий, подтверждённых цитатами"
    bad = [d for d in diffs if not d.get("ra") or not d.get("rf")]
    if bad:
        return False, f"{len(bad)} различий без цитаты с одной из сторон"
    return True, f"{len(diffs)} различий, у каждого цитаты РА и РФ"


def render(t: dict, res: dict | None, ok: bool, why: str) -> list[str]:
    out = [f"## {t['question']}", "", f"Статья РА: `{t['ra']}`. Итог: {'пройдено' if ok else 'не пройдено'} ({why}).", ""]
    if not res or res.get("status") != "ok":
        return out
    rf_act = {x["address"]: x["act"] for x in res["rf"]}
    act_of = lambda a: next((v for k, v in rf_act.items() if a.startswith(k)), "")  # noqa: E731
    out.append(f"**{res['ra']['act_title']}, ст. {res['ra']['address'].split(':art')[1]} «{res['ra']['title']}»**")
    out.append("")
    out.append("Российские нормы: " + "; ".join(
        f"{x['act']} ст. {x['number']} «{x['title']}» (ред. от {x['as_of']}, {'полное' if x['match'] == 'full' else 'частичное'} соответствие)"
        for x in res["rf"]))
    out.append("")
    for kind, title in (("differences", "Различия"), ("same", "Совпадает"), ("practical", "На практике")):
        rows = res.get(kind) or []
        if not rows:
            continue
        out.append(f"### {title}")
        out.append("")
        for r in rows:
            out.append(f"- {r['text']}")
            for c in r.get("ra") or []:
                out.append(f"  - РА, {short(c['address'])}: «{c['quote']}»")
            for c in r.get("rf") or []:
                out.append(f"  - РФ, {short(c['address'])} {act_of(c['address'])}: «{c['quote']}»")
        out.append("")
    out.append(f"Проверка утверждений второй моделью: {'да' if res.get('claims_checked') else 'нет'}; "
               f"отброшено цитат: {res.get('dropped', 0)}.")
    out.append("")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default="http://localhost:3130")
    ap.add_argument("--lang", default="ru")
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()
    tests = json.loads(TESTS.read_text("utf-8"))

    def run(t):
        base, art = t["ra"].split(":art")
        return compare(args.server, f"{CURRENT[int(base)]}:art{art}", args.lang)

    with ThreadPoolExecutor(args.workers) as ex:
        results = list(ex.map(run, tests))
    rows, body, passed = [], [], 0
    for t, res in zip(tests, results):
        ok, why = verdict(res)
        passed += ok
        rows.append(f"| {t['question']} | `{t['ra']}` | {'да' if ok else 'нет'} | {why} |")
        body += render(t, res, ok, why)
        print(f"{'ok ' if ok else 'NO '} {t['ra']}: {why}", file=sys.stderr, flush=True)
    REPORT.parent.mkdir(exist_ok=True)
    head = ["# Контрольные сравнения с правом РФ (шаг 16)", "",
            "Российские нормы приведены только для сравнения; применяется право Республики Армения. "
            "Каждая цитата дословно сверена с текстом нормы (армянской — действующей редакции, российской — "
            "редакции с ips.pravo.gov.ru на указанную дату).", "",
            f"Пройдено: {passed} из {len(tests)}.", "",
            "| Вопрос | Статья РА | Пройдено | Почему |", "|---|---|---|---|", *rows, ""]
    REPORT.with_suffix(".md").write_text("\n".join(head + body), "utf-8")
    REPORT.with_suffix(".json").write_text(json.dumps(
        [{"test": t, "result": r} for t, r in zip(tests, results)], ensure_ascii=False, indent=1), "utf-8")
    print(f"{passed} of {len(tests)} passed -> {REPORT.with_suffix('.md')}", file=sys.stderr)
    return 0 if passed == len(tests) else 1


if __name__ == "__main__":
    sys.exit(main())
