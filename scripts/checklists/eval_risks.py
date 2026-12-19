"""Step 17: evaluate the contract risk analysis on the test contracts (tests/risks/).

For each case the script runs the two stages of /api/check/risks against a running server
(detect: text to paragraphs and a type guess; analyze: findings), then
  - a seeded defect counts as found when a finding cites one of its acceptable articles
    ({base}:art{N}) with the expected severity (critical unless the case says otherwise);
    a finding on the right article with a lower severity is reported as "found, lower severity";
  - every finding with a norm has its quote checked again with scripts/faq/verify.check
    (address exists, act in force, quote verbatim). Target: 0 unverified norms.
Writes reports/risk_eval.md and reports/risk_eval.json. The server needs AI configured and, until
a lawyer approves the checklists, CHECKLISTS_ALLOW_DRAFT=1.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.request
import uuid
from pathlib import Path

from scripts.faq.verify import check, load_act, parse_address

REPO = Path(__file__).resolve().parents[2]
CASES = REPO / "tests" / "risks" / "cases.json"
CONTRACTS = REPO / "tests" / "risks" / "contracts"
REPORTS = REPO / "reports"


def post(url: str, body: bytes, ctype: str, timeout: int = 900) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=body, headers={"content-type": ctype}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as err:
        try:
            return err.code, json.loads(err.read())
        except Exception:
            return err.code, {}
    except (urllib.error.URLError, TimeoutError, ConnectionError) as err:
        # the server did not answer in time: a failed case, not a failed run
        return 0, {"error": f"no answer: {err}"}


def detect(server: str, text: str) -> tuple[int, dict]:
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in (("consent", "1"), ("text", text)):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n')
    body = ("".join(parts) + f"--{boundary}--\r\n").encode()
    return post(f"{server}/api/check/risks/detect", body, f"multipart/form-data; boundary={boundary}")


def base_article(address: str | None) -> str | None:
    """'233594:art567:p1' -> '29:art567' (the base act of the edition)."""
    if not address:
        return None
    parsed = parse_address(address)
    if not parsed or not parsed[1]:
        return None
    act = load_act(parsed[0])
    base = (act or {}).get("base_id") or parsed[0]
    return f"{base}:art{parsed[1]}"


def run_case(server: str, case: dict) -> dict:
    text = (CONTRACTS / case["file"]).read_text("utf-8")
    t0 = time.time()
    st, det = detect(server, text)
    if st != 200:
        return {"file": case["file"], "error": f"detect {st} {det.get('error')}"}
    body = {"paragraphs": det["paragraphs"], "type": case["type"], "role": case["role"],
            "date": case["date"], "lang": case.get("ui", "ru"), "consent": True}
    st, rep = post(f"{server}/api/check/risks", json.dumps(body).encode(), "application/json")
    if st != 200:
        return {"file": case["file"], "error": f"analyze {st} {rep.get('error')}", "detected_type": det.get("type")}
    findings = rep["findings"]
    unverified = []
    for f in findings:
        if f.get("address"):
            why = check(f["address"], f.get("normQuote") or "")
            if why:
                unverified.append({"id": f["id"], "address": f["address"], "why": why})
    defects = []
    for d in case["defects"]:
        want = d.get("severity", "critical")
        hits = [f for f in findings if base_article(f.get("address")) in d["articles"]]
        exact = [f for f in hits if f["severity"] == want]
        defects.append({**d, "found": bool(exact), "lower": bool(hits) and not exact,
                        "finding_ids": [f["id"] for f in hits]})
    seeded = {a for d in case["defects"] for a in d["articles"]}
    extra = [f for f in findings if f["severity"] == "critical" and base_article(f.get("address")) not in seeded]
    return {"file": case["file"], "lang": case["lang"], "type": case["type"], "role": case["role"],
            "detected_type": det.get("type"), "doc_date": det.get("docDate"),
            "defects": defects, "unverified": unverified, "counts": rep["counts"],
            "dropped": rep["dropped"], "claims_checked": rep["claimsChecked"],
            "extra_critical": [{"id": f["id"], "address": f.get("address"), "practice": f["practice"],
                                "clause": (f.get("clause") or "")[:120], "explanation": f["explanation"][:240]}
                               for f in extra],
            "findings": findings, "seconds": round(time.time() - t0)}


def report(results: list[dict]) -> str:
    total = sum(len(r.get("defects", [])) for r in results)
    found = sum(d["found"] for r in results for d in r.get("defects", []))
    lower = sum(d["lower"] for r in results for d in r.get("defects", []))
    unver = sum(len(r.get("unverified", [])) for r in results)
    norms = sum(1 for r in results for f in r.get("findings", []) if f.get("address"))
    pct = 100 * found / total if total else 0
    lines = ["# Анализ рисков договора: проверка на тестовом наборе (шаг 17)", "",
             f"Договоров: {len(results)}. Заложенных критических дефектов: {total}.", "",
             f"- Найдено как критический риск: **{found} из {total} ({pct:.0f}%)**, цель ≥ 80%.",
             f"- Найдено, но с более низкой серьёзностью: {lower}.",
             f"- Ссылок на нормы в выводах: {norms}; не прошли повторную проверку цитаты: **{unver}** (цель 0).",
             "", "| Договор | Тип (угадан) | Найдено | Пропущено | Лишние критические | Отброшено | Время, с |",
             "|---|---|---|---|---|---|---|"]
    for r in results:
        if "error" in r:
            lines.append(f"| {r['file']} | — | ошибка: {r['error']} | | | | |")
            continue
        miss = [d["id"] + (" (ниже)" if d["lower"] else "") for d in r["defects"] if not d["found"]]
        ok = sum(d["found"] for d in r["defects"])
        guess = r["detected_type"] or "—"
        mark = "" if guess == r["type"] else " ✗"
        lines.append(f"| {r['file']} | {r['type']} ({guess}{mark}) | {ok}/{len(r['defects'])} | "
                     f"{', '.join(miss) or '—'} | {len(r['extra_critical'])} | {r['dropped']} | {r['seconds']} |")
    lines += ["", "## Пропущенные дефекты", ""]
    for r in results:
        for d in r.get("defects", []):
            if not d["found"]:
                lines.append(f"- {r['file']}, {d['id']}: {d['what']} (ожидалась {', '.join(d['articles'])})"
                             + (f"; есть вывод с другой серьёзностью: № {d['finding_ids']}" if d["lower"] else ""))
    if unver:
        lines += ["", "## Цитаты, не прошедшие проверку", ""]
        for r in results:
            for u in r.get("unverified", []):
                lines.append(f"- {r['file']}, вывод {u['id']}: {u['address']}: {u['why']}")
    lines += ["", "## Критические выводы сверх заложенных", "",
              "Не ошибка сами по себе: договоры могут иметь и другие дефекты. Список для ручного просмотра.", ""]
    for r in results:
        for e in r.get("extra_critical", []):
            lines.append(f"- {r['file']}, № {e['id']} {e['address'] or 'практика'}: {e['explanation']}")
    lines += ["", "Чек-листы — черновики (ещё не утверждены юристом), для теста включены CHECKLISTS_ALLOW_DRAFT=1."]
    return "\n".join(lines) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default="http://localhost:3130")
    ap.add_argument("--only", nargs="*", help="file names to run")
    args = ap.parse_args()
    cases = json.loads(CASES.read_text("utf-8"))["cases"]
    if args.only:
        cases = [c for c in cases if c["file"] in args.only]
    results = []
    for c in cases:
        r = run_case(args.server, c)
        results.append(r)
        print(c["file"], r.get("error") or f"{sum(d['found'] for d in r['defects'])}/{len(r['defects'])}, "
              f"unverified {len(r['unverified'])}, {r['seconds']} s", flush=True)
    REPORTS.mkdir(exist_ok=True)
    out = REPORTS / "risk_eval.json"
    if args.only and out.exists():  # merge a partial rerun into the full results
        old = {r["file"]: r for r in json.loads(out.read_text("utf-8"))}
        old.update({r["file"]: r for r in results})
        results = [old[c["file"]] for c in json.loads(CASES.read_text("utf-8"))["cases"] if c["file"] in old]
    out.write_text(json.dumps(results, ensure_ascii=False, indent=1), "utf-8")
    (REPORTS / "risk_eval.md").write_text(report(results), "utf-8")
    print((REPORTS / "risk_eval.md").read_text("utf-8").split("\n\n")[2])


if __name__ == "__main__":
    main()
