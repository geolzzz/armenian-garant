"""Parse the ARLIS dump into data/processed/acts/{arlis_id}.json (format from CLAUDE.md).

    python scripts/arlis/parse_structure.py              # whole dump, 4 processes
    python scripts/arlis/parse_structure.py --limit 2000 # quick trial run
    python scripts/arlis/parse_structure.py --ids 165004 176079

Writes:
    data/processed/acts/{arlis_id}.json   one file per ARLIS document (original, edition or translation)
    data/processed/index.json             id, number, type, titles in all languages, status, dates
    data/processed/parse_report.json      validation summary + per-act issues
    data/processed/manual_review.txt      acts whose parse has issues

Notes on the source (see the step 01 report for details):
  - ARLIS keeps every consolidated edition ("Ինկորպորացիա") as a separate document whose
    parent_doc is the original act. We keep one file per document and add `base_id`
    (the original act) and `editions` (all editions of that act known to the dump).
  - Translations are separate documents linked through `versions`.
"""

from __future__ import annotations

import argparse
import json
import lzma
import multiprocessing as mp
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.arlis.preamble import clean_preamble  # noqa: E402
from scripts.arlis.textparse import html_to_lines, normalize, parse_lines  # noqa: E402
from scripts.arlis.validate import REFERENCES, check_act, iter_articles  # noqa: E402

DUMP = ROOT / "data" / "raw" / "arlis_dump" / "arlis_docs.jsonl.xz"
META = ROOT / "data" / "raw" / "arlis_dump" / "arlis_docs_metadata.jsonl.xz"
OUT = ROOT / "data" / "processed"
DUMP_FETCHED_AT = "2023-04-14T09:49:11Z"  # Last-Modified of arlis_docs.jsonl.xz
DUMP_SOURCE = "opendata.am arlis-db dump (2023-04-14)"

LANG = {"AM": "hy", "RU": "ru", "EN": "en"}

TYPE = {
    "Օրենսգիրք": "code", "Кодекс": "code", "Code": "code",
    "Օրենք": "law", "Закон": "law", "Law": "law",
    "Սահմանադրություն": "constitution", "Конституция": "constitution", "Constitution": "constitution",
    "Սահմանադրական օրենք": "constitutional_law",
    "Որոշում": "decision", "Решение": "decision", "Decision": "decision", "Постановление": "decision",
    "Հրաման": "order", "Приказ": "order", "Order": "order",
    "Համատեղ հրաման": "joint_order",
    "Հրամանագիր": "decree", "Указ": "decree", "Decree": "decree",
    "Կարգադրություն": "instruction", "Распоряжение": "instruction",
    "Համաձայնագիր": "agreement", "Соглашение": "agreement", "Agreement": "agreement",
    "Կոնվենցիա": "convention", "Конвенция": "convention", "Convention": "convention",
    "Արձանագրություն": "protocol", "Протокол": "protocol", "Protocol": "protocol",
    "Միջազգային պայմանագիր": "treaty", "Պայմանագիր": "treaty", "Договор": "treaty", "Treaty": "treaty",
    "Պաշտոնական պարզաբանում": "official_clarification", "Պարզաբանում": "clarification",
    "Վճիռ ընդդեմ Հայաստանի": "echr_judgment", "Վճիռ": "judgment",
    "Քաղվածք": "extract", "Հանձնարարական": "recommendation", "Рекомендация": "recommendation",
    "Ուղղում": "correction", "Հայտարարություն": "statement", "Կարգ": "procedure",
    "Հրահանգ": "directive", "Կանոնադրություն": "charter",
    "Փոխըմբռնման հուշագիր": "memorandum",
}
STATUS = {
    "Գործում է": "active", "Действующий": "active", "Active": "active",
    "Չի գործում": "lost_force", "Не действующий": "lost_force", "Passive": "lost_force",
    "Գործողությունը դադարեցված է": "suspended", "Действие приостановлено": "suspended",
    "Գործում է մասնակի": "partially_active", "Действует частично": "partially_active",
}
_DATE = re.compile(r"(\d{2})\.(\d{2})\.(\d{4})")


def iso(d: str | None) -> str | None:
    m = _DATE.search(d or "")
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else None


def doc_kind(raw: str | None) -> tuple[str, bool]:
    raw = raw or ""
    official = raw.startswith("Պաշտոնական")
    kind = "consolidated" if "Ինկորպորացիա" in raw else "original"
    return kind, official


# ------------------------------------------------------------------- context from metadata


def load_context() -> dict:
    """Groups (original act -> editions) and translation links, from the metadata file."""
    meta: dict[str, dict] = {}
    with lzma.open(META, "rt", encoding="utf-8") as f:
        for line in f:
            d = json.loads(line)
            d.pop("links", None)
            meta[d["uniqid"]] = d
    groups: dict[str, list[str]] = defaultdict(list)
    editions: dict[str, list[dict]] = {}
    for uid, d in meta.items():
        base = (d.get("parent_doc") or {}).get("id") or uid
        groups[base].append(uid)
    for base, members in groups.items():
        best: list = []
        for uid in members:
            cd = meta[uid].get("changed_docs") or []
            if len(cd) > len(best):
                best = cd
        eds = []
        for pair in best:
            changing = next((x for x in pair if "փոփոխող" in (x.get("type") or "")), {})
            inc = next((x for x in pair if "ինկորպորացիա" in (x.get("type") or "")), {})
            cons = inc.get("id")
            eds.append({
                "date": iso(changing.get("title")),
                "changing_act_id": int(changing["id"]) if changing.get("id", "").isdigit() else None,
                "changing_act": (changing.get("title") or "").strip() or None,
                "consolidated_id": int(cons) if cons and cons.isdigit() else None,
                "consolidated_available": bool(cons and cons in meta),
            })
        eds.sort(key=lambda e: (e["date"] or "", e["consolidated_id"] or 0))
        editions[base] = eds
    latest: dict[tuple[str, str], str] = {}
    for base, members in groups.items():
        for uid in members:
            key = (base, meta[uid]["language"])
            if key not in latest or int(uid) > int(latest[key]):
                latest[key] = uid
    return {
        "titles": {u: (d["title"], d["language"]) for u, d in meta.items()},
        "base": {u: ((d.get("parent_doc") or {}).get("id") or u) for u, d in meta.items()},
        "editions": editions,
        "latest": {v: True for v in latest.values()},
        "group_size": {b: len(m) for b, m in groups.items()},
    }


# ------------------------------------------------------------------- one document


def build_act(rec: dict, ctx: dict, keep_raw: bool = False):
    uid = rec["uniqid"]
    lang = LANG.get(rec.get("language") or "", "hy")
    kind, official_pub = doc_kind(rec.get("DocType"))
    base = ctx["base"].get(uid, uid)
    versions = {LANG.get(v["lang"], v["lang"].lower()): int(v["id"]) for v in rec.get("versions") or [] if v.get("id", "").isdigit()}
    translations = {k: v for k, v in versions.items() if v != int(uid)}
    original_id = versions.get("hy", int(uid)) if lang != "hy" else int(uid)

    body = rec.get("body") or ""
    lines = html_to_lines(body)
    res = parse_lines(lines)

    if not keep_raw:
        for a in iter_articles(res.structure):
            pass  # _raw removed after validation below

    # B2: the header of the source file (contents, spaced capitals, adoption line) is not text
    preamble, removed = clean_preamble(res.preamble, normalize(rec.get("title") or ""), res.structure)
    header = [x["text"] for x in removed]
    act = {
        "arlis_id": int(uid),
        "lang": lang,
        "original_id": original_id,
        "translations": translations,
        # Whether a ru/en text is an official translation is not in the dump; null = unknown.
        "translation_official": None if lang != "hy" else None,
        "number": normalize(rec.get("ActNumber") or ""),
        "type": TYPE.get((rec.get("ActType") or "").strip(), "other"),
        "type_raw": rec.get("ActType"),
        "title": normalize(rec.get("title") or ""),
        "status": STATUS.get((rec.get("ActStatus") or "").strip(), "unknown"),
        "status_raw": rec.get("ActStatus"),
        "dates": {
            "adopted": iso(rec.get("EnactmentDate")),
            "signed": iso(rec.get("SigningDate")),
            "ratified": iso(rec.get("RatificationDate")),
            "in_force": iso(rec.get("EffectiveDate")),
            "lost_force": iso(rec.get("InterruptDate")),
        },
        "doc_kind": kind,
        "official_publication": official_pub,
        "base_id": int(base) if str(base).isdigit() else None,
        "latest_in_source": uid in ctx["latest"],
        "organs": {
            "enacted_by": rec.get("EnactmentOrgan"),
            "signed_by": rec.get("SigningOrgan"),
            "ratified_by": rec.get("RatificationOrgan"),
            "place": rec.get("EnactmentLocation"),
        },
        "publication": normalize(rec.get("Source") or "") or None,
        "special_note": normalize(rec.get("special_note") or "") or None,
        "source_url": f"https://www.arlis.am/{lang}/acts/{uid}",
        "pdf_url": rec.get("pdf_link"),
        "files": [{"url": a.get("url", "").replace("\\", "/"), "title": a.get("title")} for a in rec.get("annexes") or []],
        "data_source": DUMP_SOURCE,
        "fetched_at": DUMP_FETCHED_AT,
        "preamble": preamble,
        "source_header": header,
        "structure": res.structure,
        "parts": res.parts,
        "annexes": res.annexes,
        "editions": ctx["editions"].get(base, []),
        "relations": {
            "amended_by": sorted({e["changing_act_id"] for e in ctx["editions"].get(base, []) if e["changing_act_id"]}),
            "amends": [],
            "related": [int(x["id"]) for x in rec.get("links") or [] if str(x.get("id", "")).isdigit()],
            "precedents": [],
            "clarifications": [],
            "unconstitutional": [],
        },
        "_has_body": bool(body.strip()),
    }
    return act, res


def _strip_private(act: dict) -> dict:
    for a in iter_articles(act["structure"]):
        a.pop("_raw", None)
    act.pop("_has_body", None)
    return act


# ------------------------------------------------------------------- workers

_CTX: dict | None = None


def _init(ctx):
    global _CTX
    _CTX = ctx


def _work(line: str):
    rec = json.loads(line)
    try:
        act, res = build_act(rec, _CTX)
        issues = check_act(act, res)
        has_body = act["_has_body"]
        n_articles = sum(1 for _ in iter_articles(act["structure"]))
        _strip_private(act)
        path = OUT / "acts" / f"{act['arlis_id']}.json"
        path.write_text(json.dumps(act, ensure_ascii=False, separators=(",", ":")), "utf-8")
        row = {
            "id": act["arlis_id"], "lang": act["lang"], "number": act["number"], "type": act["type"],
            "title": act["title"], "status": act["status"], "dates": act["dates"], "doc_kind": act["doc_kind"],
            "base_id": act["base_id"], "original_id": act["original_id"], "translations": act["translations"],
            "latest_in_source": act["latest_in_source"], "articles": n_articles, "has_body": has_body,
        }
        return row, issues, res.warnings[:10], None
    except Exception as exc:  # keep going, report it
        return {"id": int(rec["uniqid"])}, [], [], f"{type(exc).__name__}: {exc}"


def _lines(ids: set[str] | None = None, limit: int | None = None):
    n = 0
    with lzma.open(DUMP, "rt", encoding="utf-8") as f:
        for line in f:
            if ids is not None:
                i = line.find('"uniqid": "')
                uid = line[i + 11: line.find('"', i + 11)]
                if uid not in ids:
                    continue
            yield line
            n += 1
            if limit and n >= limit:
                return


def load_dump_bodies(ids: set[str]) -> dict[str, dict]:
    out = {}
    for line in _lines(ids):
        rec = json.loads(line)
        out[rec["uniqid"]] = rec
        if len(out) == len(ids):
            break
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--ids", nargs="*")
    ap.add_argument("--workers", type=int, default=max(1, mp.cpu_count()))
    args = ap.parse_args()

    (OUT / "acts").mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    ctx = load_context()
    print(f"metadata loaded: {len(ctx['titles'])} docs, {len(ctx['editions'])} acts ({time.time() - t0:.0f}s)", flush=True)

    rows, issues_by_id, warnings_by_id, failures = [], {}, {}, {}
    ids = set(args.ids) if args.ids else None
    with mp.Pool(args.workers, initializer=_init, initargs=(ctx,)) as pool:
        for n, (row, issues, warns, err) in enumerate(pool.imap_unordered(_work, _lines(ids, args.limit), chunksize=16), 1):
            if err:
                failures[row["id"]] = err
                continue
            rows.append(row)
            if issues:
                issues_by_id[row["id"]] = issues
            if warns:
                warnings_by_id[row["id"]] = warns
            if n % 5000 == 0:
                print(f"  {n} docs, {len(issues_by_id)} with issues, {time.time() - t0:.0f}s", flush=True)

    # titles in all languages
    for r in rows:
        titles = {r["lang"]: r["title"]}
        for lg, tid in r["translations"].items():
            t = ctx["titles"].get(str(tid))
            if t:
                titles[lg] = t[0]
        r["titles"] = titles
    rows.sort(key=lambda r: r["id"])

    if not args.ids and not args.limit:
        (OUT / "index.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), "utf-8")

    parsed = [r for r in rows if r["has_body"]]
    by_check = Counter(i["check"] for iss in issues_by_id.values() for i in iss)
    acts_with_issues = [i for i in issues_by_id if True]
    refs = {}
    for base, name in REFERENCES.items():
        cands = [r for r in rows if str(r["base_id"]) == base and r["lang"] == "hy" and r["has_body"]]
        if base == "NLA":
            cands = [r for r in rows if r["lang"] == "hy" and r["has_body"] and "ՆՈՐՄԱՏԻՎ ԻՐԱՎԱԿԱՆ ԱԿՏԵՐԻ ՄԱՍԻՆ" in r["title"] and r["number"].startswith("ՀՕ-180")]
        if not cands:
            refs[name] = {"found": False}
            continue
        latest = max(cands, key=lambda r: r["id"])
        refs[name] = {"found": True, "id": latest["id"], "articles": latest["articles"], "issues": issues_by_id.get(latest["id"], [])}

    summary = {
        "documents": len(rows) + len(failures),
        "with_body": len(parsed),
        "without_body": len(rows) - len(parsed),
        "failed": len(failures),
        "acts_with_issues": len(acts_with_issues),
        "issue_rate_of_parsed": round(len(acts_with_issues) / max(1, len(parsed)), 4),
        "issues_by_check": dict(by_check),
        "by_lang": dict(Counter(r["lang"] for r in rows)),
        "by_type": dict(Counter(r["type"] for r in rows).most_common()),
        "by_doc_kind": dict(Counter(r["doc_kind"] for r in rows)),
        "with_articles": sum(1 for r in rows if r["articles"]),
        "data_until": max((r["dates"]["adopted"] or "") for r in rows) if rows else None,
        "seconds": round(time.time() - t0),
    }
    report = {"summary": summary, "references": refs, "failures": failures, "issues": issues_by_id, "warnings": warnings_by_id}
    suffix = "" if not (args.ids or args.limit) else ".partial"
    (OUT / f"parse_report{suffix}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), "utf-8")
    review = [f"{i}\t{ctx['titles'].get(str(i), ('', ''))[0][:100]}\t" + "; ".join(f"{x['check']}: {x['detail']}" for x in iss[:5]) for i, iss in sorted(issues_by_id.items())]
    (OUT / f"manual_review{suffix}.txt").write_text("\n".join(review) + "\n", "utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    print(json.dumps(refs, ensure_ascii=False, indent=1)[:3000])
    return 0


if __name__ == "__main__":
    sys.exit(main())
