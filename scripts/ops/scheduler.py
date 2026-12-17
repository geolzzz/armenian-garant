"""Runs the background jobs on time inside the worker container (step 15, stage 6), instead of cron:

    daily update   every day at WORKER_DAILY_AT (default 02:30), scripts/worker/daily.py
    backup         every day at BACKUP_AT (default 04:30), scripts/ops/backup.sh (if BACKUP_AGE_RECIPIENT is set)
    uptime check   every 5 minutes, scripts/ops/healthcheck.py (if SITE_URL is set)

Times are Yerevan time (TZ, default Asia/Yerevan). Migrations are applied at start. A job that is
still running is not started again; a day missed while the container was down is caught up at
start (the daily update continues a failed or interrupted run by itself).
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
TZ = ZoneInfo(os.environ.get("TZ", "Asia/Yerevan"))
STAMPS = ROOT / "data" / "worker" / "scheduler"


def log(msg: str) -> None:
    print(f"{datetime.now(TZ):%Y-%m-%d %H:%M:%S} {msg}", flush=True)


def at(name: str, default: str) -> tuple[int, int]:
    h, m = os.environ.get(name, default).split(":")
    return int(h), int(m)


class Job:
    def __init__(self, name: str, cmd: list[str], daily: tuple[int, int] | None = None, every_min: int | None = None):
        self.name, self.cmd, self.daily, self.every = name, cmd, daily, every_min
        self.proc: subprocess.Popen | None = None
        self.last = 0.0

    def stamp(self) -> Path:
        return STAMPS / f"{self.name}.last"

    def due(self, now: datetime) -> bool:
        if self.proc and self.proc.poll() is None:
            return False
        if self.every:
            return time.time() - self.last >= self.every * 60
        h, m = self.daily
        slot = now.replace(hour=h, minute=m, second=0, microsecond=0)
        if now < slot:
            slot -= timedelta(days=1)
        done = self.stamp().read_text().strip() if self.stamp().exists() else ""
        return done < slot.isoformat()

    def start(self, now: datetime) -> None:
        if self.proc and self.proc.poll() is not None:
            log(f"{self.name} finished with code {self.proc.returncode}")
        log(f"{self.name} starts")
        self.last = time.time()
        if self.daily:
            STAMPS.mkdir(parents=True, exist_ok=True)
            self.stamp().write_text(now.isoformat())
        self.proc = subprocess.Popen(self.cmd, cwd=ROOT)


def main() -> int:
    subprocess.run([sys.executable, "-m", "scripts.db.migrate"], cwd=ROOT, check=True)
    jobs = [Job("daily", [sys.executable, "-m", "scripts.worker.daily"], daily=at("WORKER_DAILY_AT", "02:30"))]
    if os.environ.get("BACKUP_AGE_RECIPIENT"):
        jobs.append(Job("backup", ["bash", "scripts/ops/backup.sh"], daily=at("BACKUP_AT", "04:30")))
    else:
        log("backups are off: BACKUP_AGE_RECIPIENT is not set")
    if os.environ.get("SITE_URL"):
        jobs.append(Job("health", [sys.executable, "-m", "scripts.ops.healthcheck"], every_min=5))
    log("scheduler ready: " + ", ".join(j.name for j in jobs))
    while True:
        now = datetime.now(TZ)
        for j in jobs:
            if j.proc and j.proc.poll() is not None and j.proc.returncode is not None and j.last:
                if j.proc.returncode != 0:
                    log(f"{j.name} exited with code {j.proc.returncode}")
                j.proc = None
            if j.due(now):
                j.start(now)
        time.sleep(30)


if __name__ == "__main__":
    sys.exit(main())
