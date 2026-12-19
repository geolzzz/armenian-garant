"""Removes the source file's header from the text of every stored act (fix-review-01, B2).

Applies scripts/arlis/preamble.clean_preamble to:
  public/data/acts, public/data/translations (AI translations), the preambles of the edition
  stores (public/data/editions), and data/processed/acts when present.
The removed lines go to "source_header" (the editions store keeps only the cleaned text).
Idempotent: a second run removes nothing. Writes reports/preamble_clean.md.

Usage: python3 -m scripts.clean_preambles [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import random
from collections import Counter
from pathlib import Path

from scripts.arlis.preamble import clean_preamble

REPO = Path(__file__).resolve().parents[1]
PUB = REPO / "public" / "data"
REPORT = REPO / "reports" / "preamble_clean.md"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    why = Counter()
    acts_changed: dict[str, list[dict]] = {}
    samples: list[tuple[str, list[str], list[dict], list[str]]] = []
    titles: dict[int, tuple[str, list]] = {}

    def run(path: Path, label: str):
        d = json.loads(path.read_text("utf-8"))
        before = d.get("preamble") or []
        kept, removed = clean_preamble(before, d.get("title") or "", d.get("structure"))
        titles[d["arlis_id"]] = (d.get("title") or "", d.get("structure") or [])
        if not removed:
            return
        for r in removed:
            why[r["why"]] += 1
        acts_changed[label] = removed
        samples.append((label, before, removed, kept))
        if not args.dry_run:
            d["preamble"] = kept
            d["source_header"] = (d.get("source_header") or []) + [r["text"] for r in removed]
            path.write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf-8")

    for p in sorted((PUB / "acts").glob("*.json")):
        run(p, f"acts/{p.stem}")
    for p in sorted((PUB / "translations").glob("*.*.json")):
        run(p, f"translations/{p.stem}")
    processed = REPO / "data" / "processed" / "acts"
    n_processed = 0
    if processed.exists():
        for p in processed.glob("*.json"):
            before = len(acts_changed)
            run(p, f"processed/{p.stem}")
            n_processed += len(acts_changed) > before
    # Edition stores: one preamble node per edition.
    n_ed = 0
    for p in sorted((PUB / "editions").glob("*.json")):
        if p.name == "index.json":
            continue
        store = json.loads(p.read_text("utf-8"))
        title, structure = titles.get(store["act_id"], ("", []))
        changed = False
        for i, node in enumerate(store["nodes"]):
            if isinstance(node, dict) and node.get("kind") == "preamble":
                kept, removed = clean_preamble(node.get("text") or [], title, structure)
                if removed:
                    node["text"] = kept
                    changed = True
                    n_ed += 1
        if changed and not args.dry_run:
            p.write_text(json.dumps(store, ensure_ascii=False, separators=(",", ":")), "utf-8")

    pub = {k: v for k, v in acts_changed.items() if not k.startswith("processed/")}
    L = ["# Очистка начала текста актов (fix-review-01, Б2)", "",
         "Удаляется только служебная шапка исходного файла: слово «Содержание» встроенного оглавления, "
         "шапка разрядкой («ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ / Օ Ր Ե Ն Ք Ը»), строка о принятии, повтор названия "
         "и копия первого заголовка, который уже есть в структуре. Название и даты — в метаданных "
         "(вкладка «О документе»). Удалённые строки сохранены в поле `source_header`.", "",
         f"- Актов рабочего набора и переводов с удалённой шапкой: **{len(pub)}** "
         f"(из {len(list((PUB / 'acts').glob('*.json'))) + len(list((PUB / 'translations').glob('*.*.json')))})",
         f"- Полная база data/processed: {n_processed} актов",
         f"- Преамбул редакций в хранилищах редакций: {n_ed}",
         "- Удалено строк по видам: " + ", ".join(f"{k} {v}" for k, v in why.most_common()), "",
         "Виды: `header` — шапка (название государства, вид акта, название), `adopted` — строка о принятии, "
         "`contents` — слово «Содержание», `heading` — копия первого заголовка структуры.", "",
         "## Выборка 10 актов: что удалено и что осталось", ""]
    random.seed(7)
    pick = [s for s in samples if not s[0].startswith("processed/")]
    for label, before, removed, kept in sorted(random.sample(pick, min(10, len(pick)))):
        L.append(f"### {label}")
        L.append("Удалено: " + " | ".join(f"[{r['why']}] {r['text'][:80]}" for r in removed))
        L.append("Осталось: " + (" | ".join(k[:100] for k in kept) or "—"))
        L.append("")
    if not args.dry_run:
        REPORT.parent.mkdir(exist_ok=True)
        REPORT.write_text("\n".join(L) + "\n", "utf-8")
    print("\n".join(L[4:8]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
