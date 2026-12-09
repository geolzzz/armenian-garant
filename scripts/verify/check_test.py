"""Test set of the document check (step 13): tests/check/docs and tests/check/expected.json.

For every document, sends it to /api/check of a running server and compares:
  - found: every expected reference is found (a found reference overlaps it);
  - status: the found reference has the expected status;
  - extra: references found that are not expected (shown for review, not errors by themselves).
Then times a document of about 20 pages (the test documents repeated) without the AI part.

Usage: python3 -m scripts.verify.check_test [--server http://localhost:3123]
Writes reports/check_test.md and exits with 1 if found < 95% or any status is wrong.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TESTS = REPO / "tests" / "check"
REPORT = REPO / "reports" / "check_test.md"
PAGE_CHARS = 3000  # a page of a contract, roughly


def post(server: str, text: str, timeout: int = 120) -> tuple[dict, float]:
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"text\"\r\n\r\n{text}\r\n--{boundary}--\r\n").encode()
    req = urllib.request.Request(f"{server}/api/check", data=body, method="POST",
                                 headers={"content-type": f"multipart/form-data; boundary={boundary}"})
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read())
    return data, time.perf_counter() - t0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default="http://localhost:3123")
    args = ap.parse_args()

    expected = json.loads((TESTS / "expected.json").read_text("utf-8"))["docs"]
    total = found = right = 0
    rows, misses, wrong, extras = [], [], [], []
    for name, items in expected.items():
        text = (TESTS / "docs" / name).read_text("utf-8")
        rep, _ = post(args.server, text)
        joined = "\n".join(rep["paragraphs"])
        offsets, at = [], 0
        for p in rep["paragraphs"]:
            offsets.append(at)
            at += len(p) + 1
        refs = [dict(r, gs=offsets[r["para"]] + r["start"], ge=offsets[r["para"]] + r["end"]) for r in rep["refs"]]
        used: set[int] = set()
        cursor = 0
        d_found = d_right = 0
        for it in items:
            total += 1
            pos = joined.find(it["q"], cursor)
            if pos < 0:
                misses.append((name, it["q"], "text not in document"))
                continue
            cursor = pos + len(it["q"])
            hit = next((r for r in refs if r["id"] not in used and r["gs"] < cursor and pos < r["ge"]), None)
            if not hit:
                misses.append((name, it["q"], "not found"))
                continue
            used.add(hit["id"])
            found += 1
            d_found += 1
            if hit["status"] == it["status"]:
                right += 1
                d_right += 1
            else:
                wrong.append((name, it["q"], it["status"], hit["status"], hit["reason"], hit.get("address")))
        for r in refs:
            if r["id"] not in used:
                extras.append((name, r["text"], r["status"], r["reason"]))
        rows.append((name, len(items), d_found, d_right, len(rep["refs"]), rep["docDate"], rep["ms"]))

    # About 20 pages: the test documents repeated.
    corpus = "\n\n".join((TESTS / "docs" / n).read_text("utf-8") for n in expected)
    big = corpus
    while len(big) < 20 * PAGE_CHARS:
        big += "\n\n" + corpus
    rep, wall = post(args.server, big)

    recall = found / total if total else 0
    accuracy = right / found if found else 0
    L = ["# Проверка документа: тестовый набор (шаг 13)", "",
         f"Сервер: {args.server}. Документы: `tests/check/docs`, ожидания: `tests/check/expected.json`.", "",
         f"- Ожидаемых ссылок: {total}",
         f"- Найдено: {found} ({recall:.1%}), порог 95%",
         f"- Статус верный: {right} из {found} найденных ({accuracy:.1%})",
         f"- Лишних найденных ссылок: {len(extras)}",
         f"- Документ ~{len(big) // PAGE_CHARS} страниц ({len(big)} знаков, {len(rep['refs'])} ссылок): "
         f"{rep['ms']} мс на сервере, {wall * 1000:.0f} мс с передачей; порог 10 с", "",
         "| Документ | Ожидалось | Найдено | Статус верный | Всего найдено | Дата документа | мс |",
         "|---|---|---|---|---|---|---|"]
    L += [f"| {n} | {e} | {f} | {r} | {a} | {d or '—'} | {ms} |" for n, e, f, r, a, d, ms in rows]
    if misses:
        L += ["", "## Не найдены", ""] + [f"- {n}: «{q}» ({why})" for n, q, why in misses]
    if wrong:
        L += ["", "## Неверный статус", ""] + [f"- {n}: «{q}» ожидалось {e}, получено {g} ({why}, {a})" for n, q, e, g, why, a in wrong]
    if extras:
        L += ["", "## Найдены сверх ожидаемого", ""] + [f"- {n}: «{t}» {s} ({why})" for n, t, s, why in extras]
    REPORT.parent.mkdir(exist_ok=True)
    REPORT.write_text("\n".join(L) + "\n", "utf-8")
    print("\n".join(L[4:9]))
    ok = recall >= 0.95 and right == found and rep["ms"] < 10_000
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
