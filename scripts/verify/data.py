"""Step 12.1: automatic check of the data against arlis.am.

    python3 -m scripts.verify.data [--sample 200] [--seed 12] [--server http://localhost:3123]

For every Armenian act of the working set (public/data/acts) the current edition is fetched
from arlis.am (/hy/acts/{base_id}/latest, polite client: robots.txt, 1 request per second,
our User-Agent, every page cached in data/raw/http_cache; this job re-downloads on purpose,
since it checks that our copy is still current). Nothing in data/ or public/ is changed.

Checks, report in reports/data_check.md (+ reports/data_check.json):
  1. 200 random articles: our text against the text on arlis.am;
  2. acts that ARLIS changed after our load (a newer consolidated edition) -> update list;
  3. status "in force / lost force" equals the one on arlis.am;
  4. links between acts: every link in the rendered act text (served by the running app,
     /api/acts/{id}/html) points to an address that exists;
  5. every text has source_url and fetched_at (acts, translations, court decisions).
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from scripts.arlis.fetch_updates import BASE, parse_card
from scripts.arlis.validate import iter_articles
from scripts.common.http import PoliteClient
from scripts.faq import verify

REPO = Path(__file__).resolve().parents[2]
PUB = REPO / "public" / "data"
REPORTS = REPO / "reports"


def load_acts() -> dict[int, dict]:
    out = {}
    for f in sorted((PUB / "acts").glob("*.json")):
        a = json.loads(f.read_text("utf-8"))
        out[a["arlis_id"]] = a
    return out


def article_text(act: dict, number: str) -> str | None:
    t = verify.norm_text(act, number)
    return None if t is None else verify.normalize(t)


def first_diff(a: str, b: str, width: int = 70) -> str:
    i = next((k for k in range(min(len(a), len(b))) if a[k] != b[k]), min(len(a), len(b)))
    return f"ours: …{a[max(0, i - 25):i + width]}… / arlis: …{b[max(0, i - 25):i + width]}…"


def fetch_current(client: PoliteClient, base_id: int) -> dict | None:
    url = f"{BASE}/hy/acts/{base_id}/latest"
    resp = client.get(url, refresh=True)
    if resp.status_code != 200 or "act-info__wrap" not in resp.text:
        return None
    act, _ = parse_card(resp.text, url, resp.fetched_at)
    return act if act.get("arlis_id") else None


# ------------------------------------------------------------------- links in the rendered text
HREF_RE = re.compile(r'<a href="([^"]+)"')
ID_RE = re.compile(r'\bid="([^"]+)"')


def rendered_chunks(server: str, arlis_id: int) -> list[str]:
    out = []
    for n in range(200):
        try:
            with urllib.request.urlopen(f"{server}/api/acts/{arlis_id}/html?chunk={n}&locale=hy", timeout=120) as r:
                out.append(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                break
            raise
    return out


def check_links(server: str, acts: dict[int, dict]) -> dict:
    ids_of: dict[int, set[str]] = {}
    links: list[tuple[int, str]] = []
    failed: list[int] = []
    for aid, act in acts.items():
        try:
            html = "".join(rendered_chunks(server, aid))
        except Exception as e:  # noqa: BLE001
            failed.append(aid)
            print(f"  links: {aid} not rendered ({e})", flush=True)
            continue
        ids_of[aid] = set(ID_RE.findall(html))
        links += [(aid, h) for h in HREF_RE.findall(html)]
    kinds = Counter()
    broken = []
    for aid, href in links:
        if href.startswith("http"):
            kinds["external (arlis.am and other sites)"] += 1
            continue
        m = re.match(r"^(?:/(?:hy|ru|en))?(?:/acts/(\d+))?(?:#(.+))?$", href)
        if href.startswith("/") and "/practice/" in href:
            kinds["court decision"] += 1
            continue
        if not m or not (m.group(1) or m.group(2)):
            kinds["other"] += 1
            continue
        target = int(m.group(1)) if m.group(1) else aid
        anchor = m.group(2)
        kinds["within the act" if target == aid else "another act of the base"] += 1
        if target not in acts:
            broken.append({"from": aid, "href": href, "why": "act not in the base"})
        elif anchor and target in ids_of and anchor not in ids_of[target]:
            broken.append({"from": aid, "href": href, "why": "no such article/part in the act"})
    return {"total": len(links), "kinds": dict(kinds), "broken": broken, "not_rendered": failed}


# ------------------------------------------------------------------- provenance
def check_provenance() -> dict:
    res = {}
    groups = {
        "acts": sorted((PUB / "acts").glob("*.json")),
        "translations (AI)": sorted((PUB / "translations").glob("*.json")),
        "court decisions (full text)": sorted((PUB / "practice" / "decisions").glob("*.json")),
    }
    for name, files in groups.items():
        missing = []
        for f in files:
            d = json.loads(f.read_text("utf-8"))
            src = d.get("source_url")
            when = d.get("fetched_at")
            if not src or not when:
                missing.append({"file": f.name, "source_url": bool(src), "fetched_at": bool(when)})
        res[name] = {"files": len(files), "missing": missing}
    idx = json.loads((PUB / "practice" / "index.json").read_text("utf-8"))
    res["court decisions (index)"] = {"files": len(idx), "missing": [
        {"file": d["id"], "source_url": False, "fetched_at": True} for d in idx if not d.get("source_url")]}
    return res


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=200)
    ap.add_argument("--seed", type=int, default=12)
    ap.add_argument("--server", default="http://localhost:3123")
    ap.add_argument("--no-links", action="store_true")
    args = ap.parse_args()

    acts = load_acts()
    hy = {k: a for k, a in acts.items() if a["lang"] == "hy"}
    print(f"{len(acts)} documents, {len(hy)} Armenian acts", flush=True)

    # 2, 3: current edition and status of every Armenian act
    client = PoliteClient()
    current: dict[int, dict | None] = {}
    for i, (aid, a) in enumerate(hy.items(), 1):
        current[aid] = fetch_current(client, a.get("base_id") or aid)
        c = current[aid]
        print(f"[{i}/{len(hy)}] {aid} -> {c and c['arlis_id']} {a['title'][:50]}", flush=True)

    outdated, status_diff, not_found = [], [], []
    for aid, a in hy.items():
        c = current[aid]
        if not c:
            not_found.append(aid)
            continue
        if c["arlis_id"] != aid:
            outdated.append({"act": aid, "base_id": a.get("base_id"), "title": a["title"], "ours": aid,
                             "ours_from": (a.get("edition_valid") or {}).get("from"), "arlis": c["arlis_id"],
                             "arlis_from": (c.get("edition_valid") or {}).get("from")})
        if c.get("status") != a.get("status"):
            status_diff.append({"act": aid, "title": a["title"], "ours": a.get("status"), "arlis": c.get("status")})

    # 1: random articles
    rnd = random.Random(args.seed)
    pool = [(aid, art["number"]) for aid, a in hy.items() if current.get(aid)
            for art in iter_articles(a["structure"]) if art.get("status") != "repealed"]
    sample = rnd.sample(pool, min(args.sample, len(pool)))
    same, changed, differ, missing = 0, [], [], []
    for aid, num in sample:
        ours, theirs = article_text(hy[aid], num), article_text(current[aid], num)
        if theirs is None:
            missing.append({"act": aid, "article": num})
        elif ours == theirs:
            same += 1
        elif current[aid]["arlis_id"] != aid:
            changed.append({"act": aid, "article": num, "diff": first_diff(ours or "", theirs)})
        else:
            differ.append({"act": aid, "article": num, "diff": first_diff(ours or "", theirs)})

    links = None if args.no_links else check_links(args.server, acts)
    prov = check_provenance()

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    data = {"generated_at": now, "acts": len(hy), "documents": len(acts), "network_requests": client.network_requests,
            "articles": {"sample": len(sample), "same": same, "changed_by_new_edition": changed,
                         "differ_same_edition": differ, "missing_on_arlis": missing},
            "outdated": outdated, "status_diff": status_diff, "not_found": not_found,
            "links": links, "provenance": prov}
    REPORTS.mkdir(exist_ok=True)
    (REPORTS / "data_check.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
    (REPORTS / "data_check.md").write_text(render(data), "utf-8")
    print(render(data).split("\n## ")[0])
    return 0


def render(d: dict) -> str:
    a = d["articles"]
    L = [f"# Проверка данных ({d['generated_at'][:10]})", "",
         f"Скрипт `scripts/verify/data.py`. Рабочий набор: {d['acts']} армянских актов, всего {d['documents']} документов "
         f"с переводами. Запросов к arlis.am: {d['network_requests']} (не чаще 1 в секунду).", "",
         "| Проверка | Результат |", "|---|---|",
         f"| Случайные статьи совпадают с arlis.am | {a['same']} из {a['sample']} |",
         f"| …отличаются, потому что в ARLIS уже новая редакция | {len(a['changed_by_new_edition'])} |",
         f"| …отличаются при той же редакции (ошибка разбора или правка ARLIS) | {len(a['differ_same_edition'])} |",
         f"| …нет в текущей редакции на arlis.am | {len(a['missing_on_arlis'])} |",
         f"| Акты с новой редакцией в ARLIS (обновить) | {len(d['outdated'])} из {d['acts']} |",
         f"| Статус «действует / утратил силу» расходится | {len(d['status_diff'])} |",
         f"| Акт не открылся на arlis.am | {len(d['not_found'])} |"]
    if d["links"]:
        L.append(f"| Ссылки в текстах: битые | {len(d['links']['broken'])} из {d['links']['total']} |")
    miss = sum(len(v["missing"]) for v in d["provenance"].values())
    L.append(f"| Тексты без source_url или fetched_at | {miss} |")
    L += ["", "## Акты на обновление", ""]
    if d["outdated"]:
        L += ["| Акт | Название | Наша редакция | В ARLIS |", "|---|---|---|---|"]
        L += [f"| {o['ours']} | {o['title'][:70]} | {o['ours']} с {o['ours_from']} | {o['arlis']} с {o['arlis_from']} |" for o in d["outdated"]]
    else:
        L.append("Нет: все акты в текущей редакции.")
    L += ["", "## Расхождения статусов", ""]
    L += [f"- {s['act']} {s['title'][:70]}: у нас {s['ours']}, в ARLIS {s['arlis']}" for s in d["status_diff"]] or ["Нет."]
    L += ["", "## Статьи, отличающиеся при той же редакции", ""]
    L += [f"- {x['act']} ст. {x['article']}: {x['diff']}" for x in a["differ_same_edition"]] or ["Нет."]
    if a["changed_by_new_edition"]:
        L += ["", "## Статьи, изменённые новой редакцией ARLIS", ""]
        L += [f"- {x['act']} ст. {x['article']}" for x in a["changed_by_new_edition"]]
    if a["missing_on_arlis"]:
        L += ["", "## Статьи, которых нет в текущей редакции на arlis.am", ""]
        L += [f"- {x['act']} ст. {x['article']}" for x in a["missing_on_arlis"]]
    if d["links"]:
        lk = d["links"]
        L += ["", "## Ссылки в текстах актов", "",
              "Проверены ссылки в отрисованном тексте каждого документа (как их видит пользователь).", ""]
        L += [f"- {k}: {v}" for k, v in lk["kinds"].items()]
        if lk["not_rendered"]:
            L.append(f"- не удалось отрисовать: {', '.join(map(str, lk['not_rendered']))}")
        L += ["", "Битые ссылки:" if lk["broken"] else "Битых ссылок нет."]
        L += [f"- из {b['from']}: `{b['href']}` — {b['why']}" for b in lk["broken"][:100]]
    L += ["", "## Происхождение текстов", ""]
    for k, v in d["provenance"].items():
        L.append(f"- {k}: {v['files']} файлов, без source_url/fetched_at: {len(v['missing'])}")
        L += [f"  - {m['file']} (source_url: {m['source_url']}, fetched_at: {m['fetched_at']})" for m in v["missing"][:10]]
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    sys.exit(main())
