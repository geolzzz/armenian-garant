"""Step 12.2: automatic check of AI material (editorial answers and the AI lawyer's test set).

    python3 -m scripts.verify.ai_content [--faq] [--ask] [--workers 3] [--server http://localhost:3123]

For every editorial answer (faq/answers) and every answer of the AI lawyer to the test set
(scripts/ask_eval_questions.json, asked through the running app):
  1. every cited norm exists, its quote is verbatim in the edition in force, the act is in force;
  2. every cited court decision exists in the practice index;
  3. a second model, the reviewer (REVIEW_MODEL, by default another model than the one that wrote
     the answers, with a prompt of its own), reads the answer together with the cited norms and
     lists problems with a severity: statements without a norm behind them, wrong reading of a
     norm, important exceptions left out, amounts and terms that the norms do not give.
Editorial answers with a failed citation or a critical/major remark get status needs_fix and the
remarks in "review"; generate_answers.py --redo then passes the remarks to the writer once, and
what is still wrong goes to the lawyer's queue (/admin/review).
Report: reports/ai_check.md (+ reports/ai_check.json).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from scripts import llm
from scripts.faq import verify

REPO = Path(__file__).resolve().parents[2]
ANSWERS = REPO / "faq" / "answers"
REPORTS = REPO / "reports"
PRACTICE_INDEX = REPO / "public" / "data" / "practice" / "index.json"
ASK_QUESTIONS = REPO / "scripts" / "ask_eval_questions.json"

REVIEW_MODEL = os.environ.get("REVIEW_MODEL", "z-ai/glm-5.3-flash")
SEVERE = {"critical", "major"}

REVIEW_SYSTEM = """You are a senior lawyer of the Republic of Armenia who reviews answers written by an AI for a legal reference service. You get the question, the answer and the full text of every norm the answer cites (the edition in force). Judge the answer only against these norms; do not assume any other law.

Look for:
- "unsupported": a statement about the law that none of the given norms supports;
- "misreading": a norm read wrongly (wrong subject, condition, deadline, exception turned into a rule);
- "missing_exception": an exception or condition in the given norms that changes the answer for many readers and is not mentioned;
- "amount_term": an amount, percentage or deadline that is not written in the given norms, or differs from them;
- "other": anything else a lawyer would have to fix before publishing.

Severity: "critical" if a reader following the answer would act wrongly; "major" if the answer is misleading or incomplete in an important point; "minor" for wording and small gaps. Do not report style. If the answer is correct, return an empty list.
Write each remark in Russian, one or two sentences, naming the norm (its address) where it helps.
Reply with JSON only: {"issues": [{"severity": "critical|major|minor", "type": "unsupported|misreading|missing_exception|amount_term|other", "text": "...", "address": "..."}]}"""


def norm_block(address: str) -> str:
    a = verify.parse_address(address)
    act = verify.load_act(a[0]) if a else None
    if not act or not a[1]:
        return f"[{address}] (not found)"
    text = verify.norm_text(act, a[1]) or ""
    return f"[{a[0]}:art{a[1]}] {act['title']}, article {a[1]}\n{text}"


def review(question: str, answer_text: str, addresses: list[str]) -> list[dict]:
    seen, blocks = set(), []
    for addr in addresses:
        a = verify.parse_address(addr)
        key = a and (a[0], a[1])
        if key and key not in seen:
            seen.add(key)
            blocks.append(norm_block(addr))
    user = f"Question: {question}\n\nAnswer:\n{answer_text}\n\n<norms>\n" + "\n\n".join(blocks) + "\n</norms>"
    model, llm.MODEL = llm.MODEL, REVIEW_MODEL
    try:
        res = llm.chat_json(REVIEW_SYSTEM, user, max_tokens=16000, effort="low")
    finally:
        llm.MODEL = model
    issues = (res or {}).get("issues") if isinstance(res, dict) else None
    if issues is None:
        return [{"severity": "unknown", "type": "review_failed", "text": "рецензент не вернул ответ", "address": ""}]
    return [i for i in issues if isinstance(i, dict) and i.get("text")]


def check_citations(norms: list[dict]) -> list[str]:
    out = []
    for n in norms:
        why = verify.check(n["address"], n.get("quote") or "")
        if why:
            out.append(f"{n['address']}: {why}")
    return out


# ------------------------------------------------------------------- editorial answers
def faq_text(d: dict) -> str:
    ru = lambda x: (x or {}).get("ru") or ""  # noqa: E731
    parts = [f"Кратко: {ru(d.get('short_answer'))}", f"Подробно: {ru(d.get('full_answer'))}"]
    if d.get("steps"):
        parts.append("Порядок действий:\n" + "\n".join(f"- {ru(s)}" for s in d["steps"]))
    if d.get("caveats"):
        parts.append("Оговорки:\n" + "\n".join(f"- {ru(c)}" for c in d["caveats"]))
    for i, n in enumerate(d.get("norms") or [], 1):
        parts.append(f"[{i}] {n['address']}: «{n.get('quote', '')}»")
    return "\n\n".join(parts)


def check_faq(path: Path, practice_ids: set[str]) -> dict:
    d = json.loads(path.read_text("utf-8"))
    res = {"id": d["id"], "score": d.get("score", 0), "status_before": d["status"], "citations": [], "practice": [],
           "issues": []}
    if d["status"] == "needs_fix" and not d.get("norms"):
        res["skipped"] = "no answer"
        return res
    res["citations"] = check_citations(d.get("norms") or [])
    res["practice"] = [p.get("id") for p in d.get("practice") or [] if p.get("id") and p["id"] not in practice_ids]
    res["issues"] = review(d["question"]["ru"], faq_text(d), [n["address"] for n in d.get("norms") or []])
    severe = res["citations"] or res["practice"] or any(i.get("severity") in SEVERE for i in res["issues"])
    d["review"] = {"by": REVIEW_MODEL, "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "citations": res["citations"], "practice": res["practice"], "issues": res["issues"]}
    if severe and d["status"] == "auto_verified":
        d["status"] = "needs_fix"
        d["fix_reasons"] = (d.get("fix_reasons") or []) + ["reviewer: " + "; ".join(
            i["text"] for i in res["issues"] if i.get("severity") in SEVERE)[:400]]
    res["status_after"] = d["status"]
    path.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")
    return res


# ------------------------------------------------------------------- AI lawyer test set
def ask(server: str, q: str, locale: str) -> dict | None:
    req = urllib.request.Request(f"{server}/api/ask", data=json.dumps({"question": q, "locale": locale}).encode(),
                                 headers={"content-type": "application/json"})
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


def check_ask(server: str, item: dict, practice_ids: set[str]) -> dict:
    q = item["q"] if "q" in item else item["question"]
    locale = item.get("locale") or item.get("lang") or "ru"
    a = ask(server, q, locale if locale in ("hy", "ru", "en") else "ru")
    res = {"id": item.get("id"), "question": q, "citations": [], "practice": [], "issues": []}
    if not a or not a.get("citations"):
        res["skipped"] = "no answer with citations"
        return res
    norms = [{"address": c["address"], "quote": c.get("quote", "")} for c in a["citations"]]
    res["citations"] = check_citations(norms)
    res["practice"] = [p.get("id") for p in a.get("practice") or [] if p.get("id") and p["id"] not in practice_ids]
    text = f"Кратко: {a.get('short', '')}\n\nПодробно: {a.get('explanation', '')}\n\n" + "\n".join(
        f"[{i}] {n['address']}: «{n['quote']}»" for i, n in enumerate(norms, 1))
    res["issues"] = review(q, text, [n["address"] for n in norms])
    return res


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--faq", action="store_true")
    ap.add_argument("--ask", action="store_true")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--server", default="http://localhost:3123")
    args = ap.parse_args()
    if not args.faq and not args.ask:
        args.faq = args.ask = True
    practice_ids = {d["id"] for d in json.loads(PRACTICE_INDEX.read_text("utf-8"))}

    faq, asks = [], []
    with ThreadPoolExecutor(args.workers) as ex:
        if args.faq:
            files = sorted(ANSWERS.glob("*.json"))
            for i, r in enumerate(ex.map(lambda p: check_faq(p, practice_ids), files), 1):
                faq.append(r)
                print(f"[faq {i}/{len(files)}] {r['id'][:50]}: {r.get('skipped') or r.get('status_after')} "
                      f"({len(r['issues'])} remarks)", flush=True)
        if args.ask:
            qs = json.loads(ASK_QUESTIONS.read_text("utf-8"))
            qs = qs if isinstance(qs, list) else qs.get("questions", [])
            for i, r in enumerate(ex.map(lambda q: check_ask(args.server, q, practice_ids), qs), 1):
                asks.append(r)
                print(f"[ask {i}/{len(qs)}] {r['id']}: {r.get('skipped') or len(r['issues'])} remarks", flush=True)

    data = {"generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "reviewer": REVIEW_MODEL,
            "faq": faq, "ask": asks}
    REPORTS.mkdir(exist_ok=True)
    old = REPORTS / "ai_check.json"
    if old.exists() and not (args.faq and args.ask):  # keep the part that was not rerun
        prev = json.loads(old.read_text("utf-8"))
        data["faq"] = faq or prev.get("faq", [])
        data["ask"] = asks or prev.get("ask", [])
    old.write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
    (REPORTS / "ai_check.md").write_text(render(data), "utf-8")
    print(render(data).split("\n## ")[0])
    return 0


def render(d: dict) -> str:
    def summary(rows: list[dict]) -> list[str]:
        done = [r for r in rows if not r.get("skipped")]
        sev = Counter(i.get("severity") for r in done for i in r["issues"])
        typ = Counter(i.get("type") for r in done for i in r["issues"] if i.get("severity") in SEVERE)
        bad_cit = sum(1 for r in done if r["citations"])
        bad_pr = sum(1 for r in done if r["practice"])
        clean = sum(1 for r in done if not r["citations"] and not r["practice"]
                    and not any(i.get("severity") in SEVERE for i in r["issues"]))
        return [f"| Проверено | {len(done)} (без ответа: {len(rows) - len(done)}) |",
                f"| Ссылки на нормы не прошли проверку | {bad_cit} |",
                f"| Ссылки на практику не найдены | {bad_pr} |",
                f"| Замечания рецензента: критические / серьёзные / мелкие | {sev.get('critical', 0)} / {sev.get('major', 0)} / {sev.get('minor', 0)} |",
                f"| Без критических и серьёзных замечаний | {clean} из {len(done)} |",
                f"| Типы серьёзных замечаний | {', '.join(f'{k}: {v}' for k, v in typ.most_common()) or '—'} |"]

    L = [f"# Проверка ИИ-материалов ({d['generated_at'][:10]})", "",
         f"Скрипт `scripts/verify/ai_content.py`. Рецензент: `{d['reviewer']}` — другая модель, чем та, что писала "
         "ответы, с отдельным промптом. Он сверяет ответ только с текстами процитированных норм.", ""]
    for name, rows in (("Ответы редакции", d["faq"]), ("ИИ-юрист, тестовый набор", d["ask"])):
        if not rows:
            continue
        L += [f"## {name}", "", "| | |", "|---|---|", *summary(rows), ""]
        worst = sorted((r for r in rows if not r.get("skipped")),
                       key=lambda r: (-sum(i.get("severity") == "critical" for i in r["issues"]),
                                      -sum(i.get("severity") == "major" for i in r["issues"])))
        for r in worst:
            sev = [i for i in r["issues"] if i.get("severity") in SEVERE]
            if not sev and not r["citations"] and not r["practice"]:
                continue
            L.append(f"**{r['id']}**" + (f" — {r['question']}" if r.get("question") else ""))
            L += [f"- ссылка: {c}" for c in r["citations"]]
            L += [f"- практика не найдена: {p}" for p in r["practice"]]
            L += [f"- {i['severity']}, {i.get('type')}: {i['text']}" for i in sev]
            L.append("")
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    sys.exit(main())
