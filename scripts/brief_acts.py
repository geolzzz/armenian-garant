"""Short editorial AI annotations of acts for the "Briefly" tab of the document card (step 03).

For every Armenian act of the working set the model reads the title, the table of contents and
the opening articles, and writes what the act regulates and whom it concerns (hy / ru / en) plus
5-8 key articles. Every article number it names is checked against the act: a brief naming an
article that does not exist is kept with status "needs_fix" and that article is dropped.

Output: public/data/briefs/{arlis_id}.json, marked as editorial material in the interface.

    NVIDIA_API_KEY=... python3 scripts/brief_acts.py [--act 233594] [--workers 4]
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import llm  # noqa: E402
from common import lang  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ACTS = ROOT / "public" / "data" / "acts"
OUT = ROOT / "public" / "data" / "briefs"
TOC_CHARS = 9000
TEXT_CHARS = 7000

SYSTEM = """You write short editorial annotations of Armenian legal acts for lawyers and accountants.

You get the title, the table of contents and the opening text of one act. Reply with JSON only:
{"summary": {"hy": "...", "ru": "...", "en": "..."},
 "key_articles": [{"article": "15", "why": {"hy": "...", "ru": "...", "en": "..."}}]}

Rules:
- summary: 3-5 sentences in each language. What the act regulates, whom it concerns, its main
  institutions. Plain language, no evaluation, no advice, nothing that is not in the given text.
- key_articles: 5-8 articles a practitioner opens first, chosen ONLY from the table of contents
  given; "article" is the number exactly as in the table of contents; "why" is one short phrase.
  For an act without articles return an empty list.
- Do not cite numbers, amounts or deadlines unless they are in the given text.
- Armenian is the main text; Russian and English say the same thing. Use "РА" / "RA" for "ՀՀ"."""


def articles(nodes, out):
    for n in nodes:
        if n["kind"] == "article":
            out.append(n)
        else:
            articles(n.get("children") or [], out)
    return out


def toc(nodes, depth=0) -> list[str]:
    lines = []
    for n in nodes:
        label = {"section": "Բաժին", "chapter": "Գլուխ", "article": "Հոդված"}.get(n["kind"], n["kind"])
        mark = " (ուժը կորցրել է)" if n.get("status") == "repealed" else ""
        lines.append(f"{'  ' * depth}{label} {n.get('number')}. {n.get('title') or ''}{mark}")
        lines.extend(toc(n.get("children") or [], depth + 1))
    return lines


def text_of(act) -> str:
    parts = []
    for x in act.get("preamble") or []:
        parts.append(x)
    for p in act.get("parts") or []:
        parts.append(p.get("text") or "")
    for a in articles(act.get("structure") or [], []):
        if a.get("status") == "repealed":
            continue
        parts.append(f"Հոդված {a['number']}. {a.get('title') or ''}")
        for p in a.get("parts") or []:
            parts.append(p.get("text") or "")
        if sum(len(x) for x in parts) > TEXT_CHARS:
            break
    return "\n".join(parts)[:TEXT_CHARS]


def brief_lang(res: dict) -> list[str]:
    keys = [k.get("why") for k in res.get("key_articles") or [] if isinstance(k, dict)]
    return lang.wrong_fields(res, ["summary"]) + [f"key_articles.{x}" for x in lang.wrong_fields({"why": keys}, ["why"])]


def brief(act: dict) -> dict | None:
    contents = "\n".join(toc(act.get("structure") or []))
    if len(contents) > TOC_CHARS:
        contents = contents[:TOC_CHARS] + "\n[…]"
    user = f"Title: {act['title']}\nNumber: {act.get('number') or ''}\nAdopted: {(act.get('dates') or {}).get('adopted') or ''}\n\nTable of contents:\n{contents or '(no articles)'}\n\nOpening text:\n{text_of(act)}"
    res = llm.chat_json(SYSTEM + "\n- " + lang.rule(), user, max_tokens=6000)
    if not isinstance(res, dict) or not isinstance(res.get("summary"), dict):
        return None
    # Each language version in its own language (fix-review-01, A1): one more try, then a mark.
    wrong = brief_lang(res)
    if wrong:
        again = llm.chat_json(SYSTEM + "\n- " + lang.rule(strict=True), user, max_tokens=6000)
        if isinstance(again, dict) and isinstance(again.get("summary"), dict) and len(brief_lang(again)) < len(wrong):
            res = again
        wrong = brief_lang(res)
        if wrong:
            print(f"{act['arlis_id']}: wrong language in {', '.join(wrong)}", file=sys.stderr)
    summary = {l: str(res["summary"].get(l) or "").strip() for l in ("hy", "ru", "en")}
    if not summary["hy"]:
        return None
    live = {a["number"] for a in articles(act.get("structure") or [], []) if a.get("status") != "repealed"}
    keys, bad = [], 0
    for k in res.get("key_articles") or []:
        if not isinstance(k, dict):
            continue
        num = str(k.get("article") or "").strip().rstrip(".")
        why = k.get("why") if isinstance(k.get("why"), dict) else {}
        if num in live and num not in {x["article"] for x in keys}:
            keys.append({"article": num, "why": {l: str(why.get(l) or "").strip() for l in ("hy", "ru", "en")}})
        else:
            bad += 1
    return {
        "act_id": act["arlis_id"],
        "model": llm.MODEL,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_fetched_at": act.get("fetched_at"),
        "status": "needs_fix" if bad or wrong else "auto_verified",
        **({"fix_reasons": [f"wrong language in: {', '.join(wrong)}"]} if wrong else {}),
        "summary": summary,
        "key_articles": keys[:8],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--act", type=int, action="append", default=[])
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--force", action="store_true", help="rewrite briefs that already exist")
    args = ap.parse_args()
    acts = []
    for p in sorted(ACTS.glob("*.json")):
        d = json.loads(p.read_text("utf-8"))
        if d["lang"] != "hy" or (args.act and d["arlis_id"] not in args.act):
            continue
        if not (args.force or args.act) and (OUT / f"{d['arlis_id']}.json").exists():
            continue  # a rerun only fills the gaps
        acts.append(d)
    OUT.mkdir(parents=True, exist_ok=True)
    ok = bad = failed = 0

    def run(d):
        try:
            return d, brief(d)
        except Exception as e:  # noqa: BLE001 - one act failing must not stop the rest
            print(f"{d['arlis_id']}: {e}", file=sys.stderr)
            return d, None

    with ThreadPoolExecutor(args.workers) as ex:
        for d, b in ex.map(run, acts):
            if not b:
                failed += 1
                print(f"{d['arlis_id']} {d['title'][:50]}: failed", file=sys.stderr)
                continue
            (OUT / f"{d['arlis_id']}.json").write_text(json.dumps(b, ensure_ascii=False, indent=1) + "\n", "utf-8")
            ok += b["status"] == "auto_verified"
            bad += b["status"] == "needs_fix"
            print(f"{d['arlis_id']} {d['title'][:50]}: {b['status']}, {len(b['key_articles'])} key articles", file=sys.stderr)
    print(f"briefs: {ok} auto_verified, {bad} needs_fix, {failed} failed", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
