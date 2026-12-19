"""Daily update of the base (step 15, stage 5). Run once a night by a timer (deploy/worker/).

    python3 -m scripts.worker.daily                 # a run; after a failure, continues the failed run
    python3 -m scripts.worker.daily --new           # a fresh run even if the last one failed
    python3 -m scripts.worker.daily --steps import index refresh
    python3 -m scripts.worker.daily --status        # the last runs, step by step

Steps, in order (each writes a row to job_runs; a failed step stops the run, and the next start
continues from it):
  crawl    new ARLIS documents: ids after the last one found, until 400 empty ids in a row
           (WORKER_CRAWL_MAX ids at most, default 4000, about an hour at 1 request a second).
           New acts, new consolidated editions and translations all get new ids.
  recheck  the current edition of the working set (scripts/public_set.txt) and of
           WORKER_RECHECK (default 100) other laws and codes in force, those checked longest ago:
           catches a lost force or an edition that the crawl missed. All laws in about a week.
  import   changed files into PostgreSQL (scripts/db/import_acts.py), current editions recomputed.
  index    full-text vectors of the new units (scripts/db/index_search.mts).
  publicset if a working-set act got a new edition: public/data rebuilt (scripts/build_public_set.py).
  refresh  the site drops its caches: POST {SITE_URL}/api/internal/refresh with WORKER_TOKEN.
  faq      editorial answers that cite an article whose text differs in the current edition:
           data/worker/faq_review.json, for the editors.
All requests to arlis.am go through scripts.common.http.PoliteClient: robots.txt, 1 request a
second, our User-Agent, cache in data/raw/http_cache.

Alerts go to Telegram (TELEGRAM_BOT_TOKEN, WORKER_ALERT_CHAT) when a step fails, and when three
runs in a row found nothing new on arlis.am (the site may have changed its pages).
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import traceback
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from scripts.arlis.fetch_updates import DUMP_MAX_ID, crawl_forward, fetch_latest, read_public_set  # noqa: E402
from scripts.common.http import PoliteClient  # noqa: E402
from scripts.db.conn import connect, database_url  # noqa: E402

STEPS = ["crawl", "recheck", "import", "index", "publicset", "refresh", "faq"]
LOCK_KEY = 15_05_0001  # pg advisory lock: one run at a time
OUT = ROOT / "data" / "worker"


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def local_env() -> dict:
    """The environment for child processes, with .env.local filled in where the environment is silent."""
    env = dict(os.environ)
    f = ROOT / ".env.local"
    if f.exists():
        for line in f.read_text("utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip().strip('"'))
    env.setdefault("DATABASE_URL", database_url())
    return env


def run_cmd(cmd: list[str]) -> str:
    p = subprocess.run(cmd, cwd=ROOT, env=local_env(), capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:4])} exited {p.returncode}: {(p.stderr or p.stdout)[-800:]}")
    return p.stdout


# --- state between runs ---

def state_get(conn, key: str, default=None):
    row = conn.execute("SELECT value FROM worker_state WHERE key = %s", (key,)).fetchone()
    return row[0] if row else default


def state_set(conn, key: str, value) -> None:
    conn.execute(
        """INSERT INTO worker_state (key, value) VALUES (%s, %s::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""",
        (key, json.dumps(value)),
    )
    conn.commit()


# --- steps: each returns the detail stored in job_runs ---

def step_crawl(conn, ctx: dict) -> dict:
    start = state_get(conn, "crawl_next", DUMP_MAX_ID + 1)
    client = PoliteClient()
    def progress(next_id: int, last_found: int) -> None:
        state_set(conn, "crawl_next", next_id)
        conn.execute("UPDATE job_runs SET detail = detail || %s::jsonb WHERE run_id = %s AND step = 'crawl' AND status = 'running'",
                     (json.dumps({"at": next_id, "last_found": last_found}), ctx["run_id"]))

    r = crawl_forward(client, int(start), max_ids=env_int("WORKER_CRAWL_MAX", 4000), gap=400, progress=progress)
    # Ids are handed out when a document is created, some are published later: the next run
    # looks again at the last stretch after the newest document found.
    nxt = max(int(start), r["last_found"] - 50) if r["found"] else int(start)
    if r["stopped"] == "limit":
        nxt = r["checked_to"] + 1  # catching up: go on where this run stopped
    state_set(conn, "crawl_next", nxt)
    ctx["touched"] = True
    return {"start": r["start"], "checked_to": r["checked_to"], "found": len(r["found"]),
            "stopped": r["stopped"], "next": nxt, "requests": client.network_requests}


def step_recheck(conn, ctx: dict) -> dict:
    public = read_public_set()
    n = env_int("WORKER_RECHECK", 100)
    rows = conn.execute(
        """SELECT COALESCE(base_id, arlis_id) AS base, arlis_id
           FROM acts
           WHERE is_current AND lang = 'hy' AND status = 'active' AND NOT is_amending
             AND type IN ('law', 'code', 'constitution')
             AND NOT (COALESCE(base_id, arlis_id) = ANY(%s))
           ORDER BY doc->>'fetched_at' NULLS FIRST, arlis_id
           LIMIT %s""",
        (public, n),
    ).fetchall()
    current = dict(conn.execute(
        """SELECT COALESCE(base_id, arlis_id), arlis_id FROM acts
           WHERE is_current AND lang = 'hy' AND COALESCE(base_id, arlis_id) = ANY(%s)""",
        (public + [r[0] for r in rows],),
    ).fetchall())
    client = PoliteClient()
    changed, public_changed, missing = [], [], []
    for base in public + [r[0] for r in rows]:
        acts = fetch_latest(client, base, translations=True, refresh=True)
        if not acts:
            missing.append(base)
            continue
        if acts[0]["arlis_id"] != current.get(base):
            changed.append({"base": base, "was": current.get(base), "now": acts[0]["arlis_id"]})
            if base in public:
                public_changed.append(base)
    ctx["touched"] = True
    ctx["public_changed"] = public_changed
    return {"checked": len(public) + len(rows), "new_editions": changed, "public_changed": public_changed,
            "not_found": missing, "requests": client.network_requests}


def step_import(conn, ctx: dict) -> dict:
    out = run_cmd([sys.executable, "-m", "scripts.db.import_acts", "--since", ctx["since"]])
    last = [line for line in out.splitlines() if line.startswith("done in")]
    cur = [line for line in out.splitlines() if line.startswith("current editions")]
    return {"summary": (last or [""])[-1], "current": (cur or [""])[-1]}


def step_index(conn, ctx: dict) -> dict:
    out = run_cmd(["npx", "tsx", "scripts/db/index_search.mts"])
    return {"summary": out.strip().splitlines()[-1] if out.strip() else ""}


def step_publicset(conn, ctx: dict) -> dict:
    changed = ctx.get("public_changed")
    if changed is None:  # resumed run: take it from the recheck step of this run
        row = conn.execute(
            "SELECT detail FROM job_runs WHERE run_id = %s AND step = 'recheck' AND status = 'ok'",
            (ctx["run_id"],),
        ).fetchone()
        changed = (row[0] if row else {}).get("public_changed", [])
    if not changed:
        return {"skipped": "no working-set act changed"}
    run_cmd([sys.executable, "scripts/build_public_set.py"])
    ctx["working_set"] = True
    return {"rebuilt_for": changed}


def step_refresh(conn, ctx: dict) -> dict:
    site, token = os.environ.get("SITE_URL"), os.environ.get("WORKER_TOKEN")
    if not site or not token:
        return {"skipped": "SITE_URL or WORKER_TOKEN not set; the site's caches expire within hours"}
    body = json.dumps({"workingSet": bool(ctx.get("working_set"))}).encode()
    req = urllib.request.Request(
        site.rstrip("/") + "/api/internal/refresh", data=body, method="POST",
        headers={"content-type": "application/json", "authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        return {"status": res.status, "workingSet": bool(ctx.get("working_set"))}


FAQ_SQL = """
WITH cited AS (
  SELECT DISTINCT fn.answer_id, fn.article, u.arlis_id AS old_id, u.base_address
  FROM faq_norms fn JOIN units u ON u.address = fn.article AND u.kind = 'article'
),
mapped AS (
  SELECT c.*, cur.arlis_id AS cur_id
  FROM cited c
  JOIN acts o ON o.arlis_id = c.old_id
  JOIN acts cur ON COALESCE(cur.base_id, cur.arlis_id) = COALESCE(o.base_id, o.arlis_id)
               AND cur.lang = 'hy' AND cur.is_current
  WHERE cur.arlis_id <> c.old_id
),
texts AS (
  SELECT m.answer_id, m.article, m.cur_id,
    (SELECT md5(string_agg(x.text, E'\\n' ORDER BY x.ord)) FROM units x
      WHERE x.arlis_id = m.old_id AND (x.base_address = m.base_address OR x.base_address LIKE m.base_address || ':%')) AS old_text,
    (SELECT md5(string_agg(x.text, E'\\n' ORDER BY x.ord)) FROM units x
      WHERE x.arlis_id = m.cur_id AND (x.base_address = m.base_address OR x.base_address LIKE m.base_address || ':%')) AS new_text
  FROM mapped m
)
SELECT answer_id, article, cur_id, new_text IS NULL AS gone FROM texts
WHERE new_text IS DISTINCT FROM old_text
ORDER BY answer_id, article
"""


def step_faq(conn, ctx: dict) -> dict:
    rows = conn.execute(FAQ_SQL).fetchall()
    items: dict[str, list] = {}
    for answer, article, cur_id, gone in rows:
        items.setdefault(answer, []).append(
            {"article": article, "current_edition": cur_id, "reason": "repealed or renumbered" if gone else "text changed"})
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "faq_review.json").write_text(json.dumps(
        {"checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "answers": items},
        ensure_ascii=False, indent=1), "utf-8")
    return {"answers_to_review": len(items), "articles": len(rows)}


RUNNERS = {"crawl": step_crawl, "recheck": step_recheck, "import": step_import, "index": step_index,
           "publicset": step_publicset, "refresh": step_refresh, "faq": step_faq}


# --- alerts ---

def alert(text: str) -> None:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("WORKER_ALERT_CHAT")
    print(f"[alert] {text}", file=sys.stderr)
    if not token or not chat:
        return
    try:
        data = json.dumps({"chat_id": chat, "text": f"Ежедневное обновление базы: {text}"}).encode()
        req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=data,
                                     headers={"content-type": "application/json"})
        urllib.request.urlopen(req, timeout=20).read()
    except Exception as err:  # an alert that cannot be sent must not hide the run's own result
        print(f"[alert] not sent: {err}", file=sys.stderr)


def quiet_streak(conn) -> int:
    """Runs in a row whose crawl found nothing and whose recheck found no new edition."""
    rows = conn.execute(
        """SELECT run_id, bool_or((step = 'crawl' AND (detail->>'found')::int > 0)
                              OR (step = 'recheck' AND jsonb_array_length(detail->'new_editions') > 0)) AS news
           FROM job_runs WHERE status = 'ok' AND step IN ('crawl', 'recheck')
           GROUP BY run_id ORDER BY max(started_at) DESC LIMIT 5"""
    ).fetchall()
    n = 0
    for _, news in rows:
        if news:
            break
        n += 1
    return n


# --- the run ---

def resumable(conn) -> str | None:
    """The run to continue: the latest one, if its last step failed in the last two days."""
    row = conn.execute(
        """SELECT run_id, status FROM job_runs
           WHERE started_at > now() - interval '2 days' ORDER BY id DESC LIMIT 1"""
    ).fetchone()
    return row[0] if row and row[1] == "failed" else None


def status(conn, runs: int = 7) -> None:
    ids = [r[0] for r in conn.execute(
        "SELECT run_id FROM job_runs GROUP BY run_id ORDER BY max(id) DESC LIMIT %s", (runs,)).fetchall()]
    for rid in ids:
        print(f"run {rid}")
        for step, st, started, finished, detail, err in conn.execute(
            """SELECT step, status, started_at, finished_at, detail, error FROM job_runs
               WHERE run_id = %s ORDER BY id""", (rid,)
        ).fetchall():
            secs = f"{(finished - started).total_seconds():.0f} s" if finished else "-"
            info = err or json.dumps(detail, ensure_ascii=False)
            print(f"  {started:%Y-%m-%d %H:%M} {step:<9} {st:<7} {secs:>7}  {info[:160]}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--steps", nargs="*", choices=STEPS, help="only these steps")
    ap.add_argument("--new", action="store_true", help="do not continue a failed run")
    ap.add_argument("--status", action="store_true")
    args = ap.parse_args()

    conn = connect(autocommit=True)
    if args.status:
        status(conn)
        return 0
    if not conn.execute("SELECT pg_try_advisory_lock(%s)", (LOCK_KEY,)).fetchone()[0]:
        print("another run is in progress", file=sys.stderr)
        return 0

    # we hold the lock, so a step still "running" was cut off (the machine restarted): it failed
    conn.execute("""UPDATE job_runs SET status = 'failed', finished_at = now(), error = 'interrupted'
                    WHERE status = 'running'""")
    run_id = None if args.new or args.steps else resumable(conn)
    done: set[str] = set()
    if run_id:
        done = {r[0] for r in conn.execute(
            "SELECT step FROM job_runs WHERE run_id = %s AND status IN ('ok', 'skipped')", (run_id,)).fetchall()}
        first = conn.execute("SELECT detail->>'since' FROM job_runs WHERE run_id = %s ORDER BY id LIMIT 1",
                             (run_id,)).fetchone()
        since = (first and first[0]) or datetime.now(timezone.utc).date().isoformat()
        print(f"continuing run {run_id} (done: {', '.join(sorted(done)) or 'nothing'})")
    else:
        run_id = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M") + "-" + uuid.uuid4().hex[:4]
        since = datetime.now(timezone.utc).date().isoformat()
    ctx = {"run_id": run_id, "since": since}

    for step in args.steps or STEPS:
        if step in done:
            continue
        rid = conn.execute(
            "INSERT INTO job_runs (run_id, step, detail) VALUES (%s, %s, %s::jsonb) RETURNING id",
            (run_id, step, json.dumps({"since": since})),
        ).fetchone()[0]
        t0 = time.time()
        try:
            detail = RUNNERS[step](conn, ctx)
            detail["since"] = since
            st = "skipped" if "skipped" in detail else "ok"
            conn.execute(
                "UPDATE job_runs SET status = %s, finished_at = now(), detail = %s::jsonb WHERE id = %s",
                (st, json.dumps(detail, ensure_ascii=False, default=str), rid),
            )
            print(f"{step:<9} {st:<7} {time.time() - t0:6.0f} s  {json.dumps(detail, ensure_ascii=False, default=str)[:200]}", flush=True)
        except Exception as err:
            msg = f"{type(err).__name__}: {err}"
            conn.execute(
                "UPDATE job_runs SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                (msg[:4000], rid),
            )
            traceback.print_exc()
            alert(f"шаг «{step}» упал ({msg[:300]}). Следующий запуск продолжит с него.")
            return 1

    if not args.steps:
        streak = quiet_streak(conn)
        if streak >= 3:
            alert(f"{streak} запуска подряд не нашли на arlis.am ничего нового: проверьте, не изменился ли сайт.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
