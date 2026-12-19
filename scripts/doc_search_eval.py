"""Evaluation of search by meaning inside a document (step 05): 10 questions to the Civil Code.
A question counts when one of the expected articles is among the first three the AI returns.
Writes docs/doc-search-eval.md.

    python scripts/doc_search_eval.py [--base http://localhost:3000] [--act 233594]

The server must run with a model configured; AI_SEARCH_PER_10MIN=0 lifts the per-address limit.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUESTIONS = Path(__file__).with_name("doc_search_eval_questions.json")
REPORT = ROOT / "docs" / "doc-search-eval.md"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--act", type=int, default=233594)
    args = ap.parse_args()
    rows = []
    for x in json.loads(QUESTIONS.read_text("utf-8")):
        url = f"{args.base}/api/acts/{args.act}/semantic?{urllib.parse.urlencode({'q': x['q']})}"
        t0 = time.time()
        try:
            with urllib.request.urlopen(url, timeout=300) as r:
                matches = json.load(r)["matches"]
        except Exception as e:  # noqa: BLE001 - one failed question must not stop the run
            matches, err = [], str(e)
        else:
            err = ""
        got = [m["article"] for m in matches]
        hit = any(a in x["expect"] for a in got[:3])
        rows.append({**x, "got": got, "hit": hit, "took": time.time() - t0, "err": err,
                     "reason": matches[0]["reason"] if matches else ""})
        print(f'{x["id"]:6} hit={hit!s:5} got={got} {rows[-1]["took"]:.0f}s {err}', file=sys.stderr)
    hits = sum(r["hit"] for r in rows)
    lines = [
        "# Поиск по смыслу внутри документа: проверка на 10 вопросах к ГК",
        "",
        f"Правильная статья в первой тройке: **{hits} из {len(rows)}** (цель — не меньше 8).",
        "",
        "| № | Язык | Запрос | Ожидается | Ответ ИИ (по порядку) | В топ-3 | Пояснение к первой статье | Время, с |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f'| {r["id"]} | {r["lang"]} | {r["q"]} | {", ".join(r["expect"])} | {", ".join(r["got"]) or r["err"] or "—"} '
            f'| {"да" if r["hit"] else "нет"} | {r["reason"]} | {r["took"]:.0f} |'
        )
    REPORT.write_text("\n".join(lines) + "\n", "utf-8")
    print(f"top-3 hits {hits}/{len(rows)}; report: {REPORT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
