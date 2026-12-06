"""Applies db/migrations/NNNN_*.sql in order, each in its own transaction (step 15).

    python3 -m scripts.db.migrate            apply what is new
    python3 -m scripts.db.migrate --status   list applied and pending

The database comes from DATABASE_URL (for local work: postgresql://garant:garant@localhost/garant).
A rollback is a separate migration file, never an edit of an applied one: the checksum of an
applied file is stored and a changed file stops the run.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path

from scripts.db.conn import connect

REPO = Path(__file__).resolve().parents[2]
MIGRATIONS = REPO / "db" / "migrations"
NAME = re.compile(r"^(\d{4})_[\w-]+\.sql$")


def files() -> list[Path]:
    out = sorted(p for p in MIGRATIONS.glob("*.sql") if NAME.match(p.name))
    numbers = [p.name[:4] for p in out]
    if len(numbers) != len(set(numbers)):
        sys.exit("two migrations share a number")
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--status", action="store_true")
    args = ap.parse_args()
    with connect() as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            " name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        conn.commit()
        applied = dict(conn.execute("SELECT name, checksum FROM schema_migrations").fetchall())
        for path in files():
            sql = path.read_text("utf-8")
            digest = hashlib.sha256(sql.encode()).hexdigest()
            if path.name in applied:
                if applied[path.name] != digest:
                    sys.exit(f"{path.name} was changed after it was applied: write a new migration instead")
                if args.status:
                    print(f"applied  {path.name}")
                continue
            if args.status:
                print(f"pending  {path.name}")
                continue
            with conn.transaction():
                conn.execute(sql)
                conn.execute("INSERT INTO schema_migrations (name, checksum) VALUES (%s, %s)", (path.name, digest))
            print(f"applied  {path.name}")


if __name__ == "__main__":
    main()
