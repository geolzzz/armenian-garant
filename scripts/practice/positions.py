"""Legal positions of the Court of Cassation, extracted by the model.

    NVIDIA_API_KEY=... LLM_RPM=12 python3 -m scripts.practice.positions [--limit 300] [--workers 3]

For each decision (newest first, those citing the codes of the working set first) the model reads
the court's reasoning and returns 1-3 legal positions: a summary in 2-4 sentences (Armenian and
Russian) and a key fragment that must be copied word for word from the decision. A position whose
fragment is not found in the decision text is dropped. Output:
data/processed/practice/positions/{decision id}.json, status "ai_unreviewed" (material of the
editorial office, not reviewed by a lawyer).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import llm  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
PRACTICE = REPO / "data" / "processed" / "practice"
OUT = PRACTICE / "positions"
MAX_CHARS = 14000
PRIORITY = {233594, 230005, 227661, 230455}  # Civil, Civil Procedure, Labour, Tax codes (current ids)

SYSTEM = """You read decisions of the Court of Cassation of the Republic of Armenia and extract the court's legal positions (իրավական դիրքորոշում): the general rules of interpretation or application of a norm that the court states in its reasoning and that bind lower courts. Not the facts of the case, not the parties' arguments, not the outcome.

Return JSON only:
{"positions": [{"hy": "2-4 sentences in Armenian, general (no names of parties)", "ru": "the same in Russian", "quote": "the key fragment, 1-3 sentences COPIED CHARACTER FOR CHARACTER from the decision text given to you", "norms": ["e.g. ՀՀ քաղաքացիական օրենսգրքի 15-րդ հոդվածի 2-րդ մաս"]}],
 "topic_hy": "the legal issue in 5-12 words, Armenian", "topic_ru": "the same in Russian",
 "outcome": "satisfied | partly | rejected | returned | other"}

Rules: 1-3 positions, the most important first. The quote must be an exact substring of the text (same words, same order, same punctuation); do not shorten it with ellipses. If the decision states no legal position (e.g. it only returns a complaint), return {"positions": [], ...}. Never name natural persons."""


def norm(s: str) -> str:
    s = s.replace("`", "՝").replace("’", "՝").replace("'", "՝")
    s = re.sub(r"[«»\"“”„]", '"', s)
    return re.sub(r"\s+", " ", s).strip()


def reasoning(paras: list[str]) -> str:
    """The court's reasoning (between the heading of the reasoning and the operative part)."""
    start = next(
        (i for i, p in enumerate(paras) if re.search(r"պատճառաբանություն\w*\s+(?:և|եվ)\s+եզրահանգ", p) and len(p) < 400),
        None,
    )
    if start is None:
        start = next((i for i, p in enumerate(paras) if "իրավական դիրքորոշ" in p), max(0, len(paras) // 3))
    end = next(
        (i for i, p in enumerate(paras) if i > start and re.match(r"^\s*(?:Ո\s*Ր\s*Ո\s*Շ\s*Ե\s*Ց|ՈՐՈՇԵՑ)", p)),
        len(paras),
    )
    body = paras[start:end]
    text = "\n".join(body)
    if len(text) <= MAX_CHARS:
        return text
    # Too long: the opening of the reasoning, then the paragraphs that state positions.
    key = re.compile(r"իրավական դիրքորոշ|արձանագր|հարկ է համար|եզրահանգ|մեկնաբան|վերահաստատ")
    head = "\n".join(body[:6])[:3000]
    picked = sorted(body[6:], key=lambda p: -len(key.findall(p)))
    out, size = [], len(head)
    for p in picked:
        if size + len(p) > MAX_CHARS:
            continue
        out.append(p)
        size += len(p)
    order = {p: i for i, p in enumerate(body)}
    return head + "\n…\n" + "\n".join(sorted(out, key=lambda p: order[p]))


def extract(path: Path) -> str:
    doc = json.loads(path.read_text("utf-8"))
    out = OUT / f"{doc['id']}.json"
    if out.exists():
        return "skip"
    text = reasoning(doc["paragraphs"])
    user = f"Case {doc.get('case_number')}, decision of {doc.get('date')}.\n\nDECISION TEXT (reasoning):\n{text}"
    res = llm.chat_json(SYSTEM, user, max_tokens=3000)
    if not isinstance(res, dict):
        return "unparsed"
    full = norm(" ".join(doc["paragraphs"]))
    kept, dropped = [], 0
    for p in res.get("positions") or []:
        q = norm(str(p.get("quote") or "")).strip('"')
        if len(q) >= 40 and q in full:
            kept.append({"hy": p.get("hy"), "ru": p.get("ru"), "quote": q, "norms": p.get("norms") or []})
        else:
            dropped += 1
    data = {
        "id": doc["id"],
        "positions": kept,
        "dropped_unverified": dropped,
        "topic_hy": res.get("topic_hy"),
        "topic_ru": res.get("topic_ru"),
        "outcome": res.get("outcome") if res.get("outcome") in ("satisfied", "partly", "rejected", "returned") else "other",
        "status": "ai_unreviewed",
        "model": llm.MODEL,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    out.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
    return f"{len(kept)} kept, {dropped} dropped"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=300)
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    cands = []
    for f in (PRACTICE / "cassation").glob("*.json"):
        d = json.loads(f.read_text("utf-8"))
        if not d.get("paragraphs"):
            continue
        acts = {n.get("act_id") for n in d.get("norms") or [] if n.get("address")}
        if not acts:
            continue
        cands.append((bool(acts & PRIORITY), d.get("date") or "", f))
    cands.sort(key=lambda x: (x[0], x[1]), reverse=True)
    todo = [f for _, _, f in cands[: args.limit]]
    print(f"{len(cands)} candidates, {len(todo)} to do", flush=True)

    def run(f: Path):
        try:
            return f.stem, extract(f)
        except Exception as e:  # one failure must not stop the run
            return f.stem, f"error: {e}"

    with ThreadPoolExecutor(args.workers) as ex:
        for i, (stem, res) in enumerate(ex.map(run, todo), 1):
            print(f"[{i}/{len(todo)}] {stem}: {res}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
