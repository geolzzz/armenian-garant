"""Editorial answers whose cited norms changed (step 12, section 4).

Run after every update of the working set (scripts/build_public_set.py). For each norm cited by an
answer in faq/answers:
  - the address still points to the edition in force and the quote matches -> nothing to do;
  - the act has a newer edition, the same unit exists there and the quote still matches it word
    for word -> the address moves to the new edition (the norm itself did not change);
  - otherwise (unit gone, text changed, act lost force) -> the answer gets status needs_fix with the
    reason, and goes back to generation and to the lawyer's queue.
A lawyer-approved answer loses its approval only in the last case.

Usage: python3 -m scripts.verify.norm_changes [--dry-run]
Writes reports/norm_changes.md.
"""
from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timezone
from pathlib import Path

from scripts.faq import verify

REPO = Path(__file__).resolve().parents[2]
ANSWERS = REPO / "faq" / "answers"
REPORT = REPO / "reports" / "norm_changes.md"


def current_editions() -> tuple[dict[int, int], dict[int, int]]:
    """base_id -> arlis_id of the Armenian edition in the working set; arlis_id -> base_id for every act."""
    current, base_of = {}, {}
    for p in verify.ACTS.glob("*.json"):
        a = json.loads(p.read_text("utf-8"))
        base = a.get("base_id") or a["arlis_id"]
        base_of[a["arlis_id"]] = base
        if a.get("lang") == "hy" and a.get("original_id", a["arlis_id"]) == a["arlis_id"]:
            current[base] = a["arlis_id"]
    return current, base_of


def base_from_answer(arlis_id: int, base_of: dict[int, int]) -> int | None:
    """Base act of an edition that may no longer be in the working set: look in the edition archive."""
    if arlis_id in base_of:
        return base_of[arlis_id]
    # public/data/editions/{current id}.json lists every edition of the act it knows
    for p in (REPO / "public" / "data" / "editions").glob("*.json"):
        h = json.loads(p.read_text("utf-8"))
        if any(e.get("id") == arlis_id for e in h.get("editions") or []):
            return h.get("base_id")
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="report only, do not change answers")
    args = ap.parse_args()

    today = date.today().isoformat()
    current, base_of = current_editions()
    moved, broken, unknown = [], [], []
    for p in sorted(ANSWERS.glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        changed, reasons = False, []
        for n in d.get("norms") or []:
            a = verify.parse_address(n["address"])
            if not a or not a[1]:
                continue
            old_id = a[0]
            base = base_from_answer(old_id, base_of)
            new_id = current.get(base) if base else None
            if new_id is None:
                unknown.append((d["id"], n["address"]))
                continue
            if new_id == old_id and verify.check(n["address"], n["quote"], today) is None:
                continue
            new_addr = ":".join([str(new_id), *n["address"].split(":")[1:]])
            if verify.check(new_addr, n["quote"], today) is None:
                moved.append((d["id"], n["address"], new_addr))
                n["address"] = new_addr
                changed = True
            else:
                reason = verify.check(new_addr, n["quote"], today)
                broken.append((d["id"], n["address"], new_addr, reason))
                reasons.append(f"norm changed: {n['address']} -> {new_addr} ({reason})")
        if reasons:
            d["status"] = "needs_fix"
            d["fix_reasons"] = (d.get("fix_reasons") or []) + reasons
            d["norm_changed_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            changed = True
        if changed and not args.dry_run:
            p.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")

    L = ["# Изменения процитированных норм", "",
         f"Проверено: {datetime.now(timezone.utc).isoformat(timespec='seconds')}"
         + (" (без записи изменений)" if args.dry_run else ""), "",
         f"- адрес перенесён в новую редакцию, текст нормы тот же: {len(moved)}",
         f"- норма изменилась, ответ отправлен на доработку (needs_fix): {len(broken)}",
         f"- акт не найден в рабочем наборе: {len(unknown)}", ""]
    if broken:
        L += ["## На доработку", ""] + [f"- `{i}`: {o} → {nw} ({r})" for i, o, nw, r in broken] + [""]
    if moved:
        L += ["## Перенесены", ""] + [f"- `{i}`: {o} → {nw}" for i, o, nw in moved] + [""]
    if unknown:
        L += ["## Акт не найден", ""] + [f"- `{i}`: {a}" for i, a in unknown] + [""]
    REPORT.parent.mkdir(exist_ok=True)
    REPORT.write_text("\n".join(L), "utf-8")
    print(f"moved {len(moved)}, needs_fix {len(broken)}, unknown {len(unknown)} -> {REPORT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
