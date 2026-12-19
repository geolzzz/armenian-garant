"""Evaluation of the AI lawyer (step 06): 30 questions on the Civil, Labour, Tax and Civil
Procedure codes in Armenian, Russian and English.

For every answer the script checks, independently of the server's own check, that each shown
citation exists in public/data (or, for acts outside the working set, in data/processed) and that its quote is verbatim in that norm's text, and whether
an expected article is among the citations. Writes docs/ask-eval.md.

    python scripts/ask_eval.py [--base http://localhost:3000] [--only gk-1,tk-2]

The server must run with AI_API_KEY set; set ASK_PER_10MIN=0 there to lift the per-address limit.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import unicodedata
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ACTS = ROOT / "public" / "data" / "acts"
# the whole base (step 15): citations of acts outside the working set are checked there
ALL_ACTS = ROOT / "data" / "processed" / "acts"
QUESTIONS = Path(__file__).with_name("ask_eval_questions.json")
REPORT = ROOT / "docs" / "ask-eval.md"
ADDRESS = re.compile(r"^(\d+):art([\w.-]+)(?::p([\w.-]+))?(?::pt([\w.-]+))?$")

_acts: dict[int, dict] = {}


def act(aid: int) -> dict | None:
    if aid not in _acts:
        p = ACTS / f"{aid}.json"
        if not p.exists():
            p = ALL_ACTS / f"{aid}.json"
        _acts[aid] = json.loads(p.read_text("utf-8")) if p.exists() else None
    return _acts[aid]


def articles(nodes):
    for n in nodes:
        if n["kind"] == "article":
            yield n
        yield from articles(n.get("children") or [])


def part_text(p: dict) -> str:
    out = [p["text"]]
    for pt in p.get("points") or []:
        out.append(f'{pt["number"]}) {pt["text"]}')
        for sp in pt.get("subpoints") or []:
            out.append(f'{sp["number"]}) {sp["text"]}')
    return "\n".join(out)


def norm_text(address: str) -> str | None:
    m = ADDRESS.match(address)
    if not m:
        return None
    a = act(int(m[1]))
    # Only the Armenian original counts: a translation may lag behind the edition in force.
    if not a or a["lang"] != "hy":
        return None
    art = next((n for n in articles(a["structure"]) if n["number"] == m[2]), None)
    if not art:
        return None
    if not m[3]:
        return "\n".join([*(art.get("intro") or []), *(part_text(p) for p in art.get("parts") or [])])
    p = next((x for x in art.get("parts") or [] if x["number"] == m[3]), None)
    if not p:
        return None
    if not m[4]:
        return part_text(p)
    pt = next((x for x in p.get("points") or [] if x["number"] == m[4]), None)
    if not pt:
        return None
    return "\n".join([pt["text"], *(f'{s["number"]}) {s["text"]}' for s in pt.get("subpoints") or [])])


def normalize(s: str) -> str:
    s = unicodedata.normalize("NFC", s).replace("և", "եւ")
    s = s.replace("։", ":").replace("՝", "`").replace("´", "`").replace("․", ".")
    s = re.sub(r"[՛՜՞]", "", s)
    s = re.sub(r"[«»“”„‚\"‘’'՚]", '"', s)
    s = re.sub(r"[‐‑‒–—―֊]", "-", s)
    s = re.sub(r"[  -​ ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def quote_ok(quote: str, text: str) -> bool:
    hay = normalize(text)
    frags = [f.strip(' "') for f in re.split(r"\s*(?:\.\.\.|…)\s*", normalize(quote))]
    frags = [f for f in frags if f]
    if not frags or any(len(f) < 12 for f in frags):
        return False
    at = 0
    for f in frags:
        i = hay.find(f, at)
        if i < 0:
            return False
        at = i + len(f)
    return True


def ask(base: str, q: str) -> tuple[list[dict], float]:
    req = urllib.request.Request(
        f"{base}/api/ask",
        data=json.dumps({"question": q, "locale": "ru"}).encode(),
        headers={"content-type": "application/json"},
        method="POST",
    )
    t0 = time.time()
    events = []
    with urllib.request.urlopen(req, timeout=600) as res:
        for line in res:
            line = line.strip()
            if line:
                events.append(json.loads(line))
    return events, time.time() - t0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3000")
    ap.add_argument("--only", default="")
    ap.add_argument("--questions", type=Path, default=QUESTIONS)
    ap.add_argument("--report", type=Path, default=REPORT)
    args = ap.parse_args()
    qs = json.loads(args.questions.read_text("utf-8"))
    if args.only:
        keep = set(args.only.split(","))
        qs = [x for x in qs if x["id"] in keep]

    rows = []
    for x in qs:
        try:
            events, took = ask(args.base, x["q"])
        except Exception as e:  # noqa: BLE001 - one failed question must not stop the run
            rows.append({**x, "status": f"error: {e}", "cites": [], "bad": 0, "hit": False, "took": 0})
            print(x["id"], "error", e, file=sys.stderr)
            continue
        done = next((e for e in events if e["t"] == "done"), None)
        err = next((e for e in events if e["t"] == "error"), None)
        cites = done["answer"]["citations"] if done else []
        bad = [c["address"] for c in cites if not ((t := norm_text(c["address"])) and quote_ok(c["quote"], t))]
        arts = {re.sub(r":p.*$", "", c["address"]) for c in cites}
        hit = any(e in arts for e in x["expect"])
        status = done["answer"]["status"] if done else f'error: {err["code"] if err else "no answer"}'
        rows.append({
            **x, "status": status, "cites": [c["address"] for c in cites], "bad": len(bad),
            "rejected": done["answer"]["rejected"] if done else 0, "hit": hit, "took": took,
            "short": done["answer"]["short"] if done else "",
            "model": (done["answer"].get("model") or "") if done else "",
        })
        print(f'{x["id"]:6} {status:9} hit={hit!s:5} cites={len(cites)} bad={len(bad)} {took:.0f}s {rows[-1]["model"]}', file=sys.stderr)

    hits = sum(r["hit"] for r in rows)
    bad = sum(r["bad"] for r in rows)
    lines = [
        "# ИИ-юрист: проверка на 30 вопросах",
        "",
        f"Вопросов: {len(rows)}. Верная норма в ответе: **{hits}** (цель — не меньше 24). "
        f"Непроверенных ссылок в показанных ответах: **{bad}** (цель — 0).",
        "",
        "Ссылка засчитывается, если её адрес есть в `public/data` и цитата дословно входит в текст нормы "
        "(проверка этого скрипта, независимая от проверки сервера). «Норма найдена» — среди ссылок есть "
        "одна из ожидаемых статей.",
        "",
        "| № | Кодекс | Язык | Вопрос | Ожидается | Ссылки в ответе | Убрано проверкой | Норма найдена | Модель | Время, с |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        lines.append(
            f'| {r["id"]} | {r["code"]} | {r["lang"]} | {r["q"]} | {", ".join(e.split(":")[1] for e in r["expect"])} '
            f'| {", ".join(r["cites"]) or r["status"]} | {r.get("rejected", 0)} | {"да" if r["hit"] else "нет"} | {r.get("model") or "—"} | {r["took"]:.0f} |'
        )
    args.report.write_text("\n".join(lines) + "\n", "utf-8")
    print(f"hits {hits}/{len(rows)}, unverified shown {bad}; report: {args.report}", file=sys.stderr)
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
