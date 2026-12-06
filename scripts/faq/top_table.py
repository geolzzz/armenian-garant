"""Markdown table of the top questions for review (step 10): faq/top50.md

    python3 -m scripts.faq.top_table [--top 50]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TOPIC_RU = {
    "labour": "Труд", "foreigners": "Иностранцы", "company": "Компании", "tax": "Налоги",
    "property": "Недвижимость", "family": "Семья", "consumer": "Потребители", "debt": "Долги",
    "traffic": "ДТП/водители", "data": "Перс. данные", "court": "Суд", "other": "Другое",
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=50)
    args = ap.parse_args()
    data = json.loads((REPO / "faq" / "questions.json").read_text("utf-8"))
    qs = data["questions"]
    lines = [
        f"# Топ-{args.top} частых вопросов (шаг 10)",
        "",
        f"Всего вопросов: {len(qs)}. Сформировано {data['generated_at'][:10]}. Балл 0–100: число независимых "
        "сигналов, языки и типы сигналов, официальный FAQ, свежесть, связь с изменениями закона за 12 месяцев.",
        "",
        "| # | Вопрос | Тема | Балл | Сигналов | Связанные акты |",
        "|---|---|---|---|---|---|",
    ]
    for i, q in enumerate(qs[: args.top], 1):
        acts = "; ".join(a["title"].replace("ՀՀ ", "")[:40] for a in q["related_acts"][:2]) or "—"
        mark = " ⚑" if (q.get("recent_change") or {}).get("kind") == "source" else ""
        lines.append(f"| {i} | {q['question']['ru']}{mark} | {TOPIC_RU.get(q['topic'], q['topic'])} | "
                     f"{q['score']} | {q['signals_count']} | {acts} |")
    lines += ["", "⚑ — вопрос о недавнем изменении закона в нашей базе."]
    (REPO / "faq" / "top50.md").write_text("\n".join(lines) + "\n", "utf-8")
    print(f"faq/top50.md: {min(args.top, len(qs))} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
