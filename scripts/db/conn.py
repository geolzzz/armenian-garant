"""Connection to the project database (step 15). DATABASE_URL, from the environment or .env.local."""

from __future__ import annotations

import os
from pathlib import Path

import psycopg

REPO = Path(__file__).resolve().parents[2]


def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        env = REPO / ".env.local"
        if env.exists():
            for line in env.read_text("utf-8").splitlines():
                if line.startswith("DATABASE_URL="):
                    url = line.split("=", 1)[1].strip().strip('"')
    if not url:
        raise SystemExit("DATABASE_URL is not set (see .env.example)")
    return url


def connect(**kw) -> psycopg.Connection:
    return psycopg.connect(database_url(), **kw)
