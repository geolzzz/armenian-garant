"""Recheck of all editorial answers by the new footnote rules (fix-review-01, A2.4 and B3).

For every answer in faq/answers:
  - footnotes [n] become [[address]] (through the stored list of norms);
  - a reviewer model judges every Armenian sentence with a footnote against its norm
    (scripts/faq/footnotes.py); "no" removes the footnote in all three languages, and the answer
    goes to needs_fix with the reason; a norm left without footnotes leaves the list;
  - the list of norms is put in the order of first appearance;
  - steps written as one string "1. … 2. …" are split into one step per item (B3);
  - "checks" records both checks; the badge "links checked" needs checks.footnotes.
Writes reports/footnotes_recheck.md.

Usage: LLM_MODEL=... python3 -m scripts.faq.recheck_footnotes [--only ID ...] [--workers 4] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from scripts import llm
from scripts.faq import footnotes
from scripts.faq.generate_answers import check_footnotes, split_steps, texts_list

REPO = Path(__file__).resolve().parents[2]
ANSWERS = REPO / "faq" / "answers"
REPORT = REPO / "reports" / "footnotes_recheck.md"


def tri_texts(d: dict) -> dict:
    addrs = [n["address"] for n in d.get("norms") or []]

    def conv(x):
        return {k: footnotes.legacy_to_address(x.get(k, ""), addrs) for k in ("hy", "ru", "en")}

    return {
        "short_answer": conv(d.get("short_answer") or {}),
        "full_answer": conv(d.get("full_answer") or {}),
        "steps": split_steps([conv(s) for s in d.get("steps") or []]),
        "caveats": [conv(c) for c in d.get("caveats") or []],
    }


def recheck(path: Path, dry: bool) -> dict:
    d = json.loads(path.read_text("utf-8"))
    row = {"id": d["id"], "before": d["status"], "after": d["status"], "removed": [], "partial": 0,
           "norms_dropped": 0, "steps_before": len(d.get("steps") or []), "steps_after": None, "checked": False}
    if not d.get("norms") or not d.get("full_answer"):
        return row
    t = tri_texts(d)
    row["steps_after"] = len(t["steps"])
    verdicts, removed = check_footnotes(t)
    row["checked"] = verdicts is not None
    row["removed"] = [{"address": v["address"], "sentence": v["sentence"][:160], "why": v["why"]} for v in removed]
    row["partial"] = sum(v["verdict"] == "partial" for v in verdicts or [])
    marked = set(footnotes.addresses(" ".join(texts_list(t, "hy"))))
    by_addr = {n["address"]: n for n in d["norms"]}
    order = [a for a in footnotes.norm_order(texts_list(t, "hy"), list(by_addr)) if a in marked]
    row["norms_dropped"] = len(by_addr) - len(order)
    d.update(t)
    d["norms"] = [by_addr[a] for a in order]
    d["checks"] = {"quotes": True, "footnotes": verdicts is not None, "footnotes_partial": row["partial"]}
    reasons = [r for r in d.get("fix_reasons") or [] if not r.startswith("footnote")]
    if removed:
        reasons += [f"footnote not supported by its norm: [[{v['address']}]] «{v['sentence'][:120]}»" for v in removed]
    if not order:
        reasons.append("no footnote left after the statement-norm check")
    d["fix_reasons"] = reasons
    if d["status"] in ("auto_verified", "lawyer_approved") and (removed or not order):
        d["status"] = "needs_fix"
    row["after"] = d["status"]
    if not dry:
        path.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")
    return row


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*", default=[])
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    paths = sorted(p for p in ANSWERS.glob("*.json") if not args.only or p.stem in args.only)
    rows = []
    with ThreadPoolExecutor(args.workers) as ex:
        for i, r in enumerate(ex.map(lambda p: recheck(p, args.dry_run), paths), 1):
            rows.append(r)
            print(f"[{i}/{len(paths)}] {r['id']}: {r['before']} -> {r['after']}, removed {len(r['removed'])}, "
                  f"partial {r['partial']}{'' if r['checked'] else ', NOT CHECKED'}", flush=True)
    changed = [r for r in rows if r["before"] != r["after"]]
    removed = sum(len(r["removed"]) for r in rows)
    split = [r for r in rows if r["steps_after"] is not None and r["steps_after"] != r["steps_before"]]
    L = ["# Перепроверка сносок ответов редакции (fix-review-01, A2.4)", "",
         f"Модель-рецензент: {llm.MODEL}. Ответов: {len(rows)}, проверено рецензентом: {sum(r['checked'] for r in rows)}.", "",
         f"- Снято сносок (норма не подтверждает утверждение): **{removed}** в {sum(bool(r['removed']) for r in rows)} ответах",
         f"- Сносок с вердиктом «частично» (оставлены): {sum(r['partial'] for r in rows)}",
         f"- Норм убрано из списка (не осталось ни одной сноски): {sum(r['norms_dropped'] for r in rows)}",
         f"- Ответов сменили статус: **{len(changed)}**",
         f"- Ответов, где шаги разбиты на отдельные пункты (Б3): {len(split)}", ""]
    if changed:
        L += ["## Сменили статус", "", "| Ответ | Было | Стало | Снято сносок |", "|---|---|---|---|"]
        L += [f"| {r['id']} | {r['before']} | {r['after']} | {len(r['removed'])} |" for r in changed]
    if removed:
        L += ["", "## Снятые сноски", ""]
        for r in rows:
            for x in r["removed"]:
                L.append(f"- {r['id']}: [[{x['address']}]] «{x['sentence']}» — {x['why']}")
    if not args.dry_run and not args.only:  # a partial run does not replace the full report
        REPORT.parent.mkdir(exist_ok=True)
        REPORT.write_text("\n".join(L) + "\n", "utf-8")
    print("\n".join(L[2:9]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
