"""Known AI errors for the system prompts of steps 06 and 11 (step 12.3).

Sources:
  faq/review_log.jsonl   decisions of the reviewing lawyer on /admin/review (comment, the reviewer's
                         remark types on that answer);
  faq/answers/*.json     remarks of the AI reviewer (scripts/verify/ai_content.py), counted by type.

Writes:
  lib/ai/prompts/known_errors.md       for people: what the lawyer and the reviewer keep finding;
  lib/ai/prompts/known-errors.gen.ts   the same rules as a string for lib/ai/ask.ts (generated,
                                       so the server needs no file read at runtime).
scripts/faq/generate_answers.py reads the .md file itself.

Only lawyer comments become free-text rules. AI reviewer remarks only switch on a fixed rule per
remark type once the type is frequent, so one wrong remark of the reviewer does not steer the model.

Usage: python3 -m scripts.verify.known_errors [--min-type 3]
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
LOG = REPO / "faq" / "review_log.jsonl"
ANSWERS = REPO / "faq" / "answers"
MD = REPO / "lib" / "ai" / "prompts" / "known_errors.md"
TS = REPO / "lib" / "ai" / "prompts" / "known-errors.gen.ts"
MAX_COMMENTS = 30

# Fixed rule per remark type of the reviewer (REVIEW_SYSTEM in ai_content.py).
TYPE_RULES = {
    "misreading": "Read each condition of a norm literally: who it is about (employee or employer, buyer or "
                  "seller, taxpayer or tax authority), and whether it says \"may\" or \"must\". Do not swap the "
                  "parties or turn a right into a duty.",
    "missing_exception": "Before stating a general rule, look in the given norms for exceptions, special cases and "
                         "conditions (\"except\", \"unless\", \"if\", \"in cases provided by law\") and state them.",
    "amount_term": "Copy every amount, rate, term and deadline exactly as the norm gives it, with its unit "
                   "(days or working days, months, AMD, percent), and do not compute new figures the norm does "
                   "not give.",
    "unsupported": "Every statement must rest on a given norm cited with its marker. If no given norm supports "
                   "a point, leave the point out or say in caveats that the norms do not settle it.",
}


def lawyer_comments() -> list[dict]:
    if not LOG.exists():
        return []
    out, seen = [], set()
    for line in reversed(LOG.read_text("utf-8").splitlines()):
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        c = (e.get("comment") or "").strip()
        if not c or c.lower() in seen:
            continue
        seen.add(c.lower())
        out.append(e)
        if len(out) >= MAX_COMMENTS:
            break
    return out


def reviewer_types() -> Counter:
    types: Counter = Counter()
    for p in ANSWERS.glob("*.json"):
        d = json.loads(p.read_text("utf-8"))
        for i in (d.get("review") or {}).get("issues") or []:
            if i.get("severity") in ("critical", "major"):
                types[i.get("type") or "other"] += 1
    return types


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--min-type", type=int, default=3, help="reviewer remarks of a type needed to switch its rule on")
    args = ap.parse_args()

    comments = lawyer_comments()
    types = reviewer_types()
    rules = [TYPE_RULES[t] for t, n in types.most_common() if t in TYPE_RULES and n >= args.min_type]

    prompt = []
    if rules or comments:
        prompt.append("Known errors in earlier answers. Avoid them:")
        prompt += [f"- {r}" for r in rules]
        if comments:
            prompt.append("Remarks of the reviewing lawyer on earlier answers (in Russian):")
            prompt += [f"- {e['comment']}" for e in comments]
    text = "\n".join(prompt)

    md = ["# Известные ошибки ИИ", "",
          "Собрано `python3 -m scripts.verify.known_errors` из решений юриста (`faq/review_log.jsonl`) и",
          "замечаний ИИ-рецензента (`faq/answers/*.json`). Добавляется в системные промпты ИИ-юриста",
          "(шаг 06, `lib/ai/ask.ts`) и генерации ответов редакции (шаг 11, `scripts/faq/generate_answers.py`).", "",
          "## Замечания рецензента по типам (критические и существенные)", ""]
    md += [f"- {t}: {n}" for t, n in types.most_common()] or ["- нет"]
    md += ["", f"## Правила, включённые в промпт (тип встречается не реже {args.min_type} раз)", ""]
    md += [f"- {r}" for r in rules] or ["- нет"]
    md += ["", "## Комментарии юриста", ""]
    md += [f"- {e.get('at', '')[:10]}, {e.get('action')}, `{e.get('id')}`: {e['comment']}" for e in comments] or ["- пока нет"]
    md += ["", "## Текст для промпта", "", "```", text or "(пусто)", "```", ""]
    MD.write_text("\n".join(md), "utf-8")
    TS.write_text(
        "// Generated by scripts/verify/known_errors.py from lawyer decisions and reviewer remarks. Do not edit.\n"
        f"export const KNOWN_ERRORS = {json.dumps(text, ensure_ascii=False)};\n",
        "utf-8",
    )
    print(f"{len(rules)} rules, {len(comments)} lawyer comments -> {MD.relative_to(REPO)}, {TS.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
