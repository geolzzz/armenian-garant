import { statfs } from "node:fs/promises";
import { connection } from "next/server";
import { db, hasDatabase } from "@/lib/db";

// For the uptime monitor (scripts/ops/healthcheck.py, step 15 stage 6): 200 when everything is
// fine, 503 otherwise. Statuses only, no error texts or paths: the address is public.
const WORKER_MAX_AGE_H = 36;
const DISK_MIN_FREE = 0.1;

type Check = "ok" | "fail" | "stale" | "off";

export async function GET() {
  await connection();
  const checks: Record<string, Check> = { app: "ok" };

  if (hasDatabase()) {
    try {
      await db().query("SELECT 1");
      checks.database = "ok";
      const { rows } = await db().query<{ status: string; age_h: number }>(
        `SELECT status, extract(epoch FROM now() - started_at) / 3600 AS age_h
         FROM job_runs ORDER BY id DESC LIMIT 1`,
      );
      checks.dailyUpdate = !rows.length
        ? "off"
        : rows[0].status === "failed"
          ? "fail"
          : rows[0].age_h > WORKER_MAX_AGE_H && rows[0].status !== "running"
            ? "stale"
            : "ok";
    } catch {
      checks.database = "fail";
    }
  } else {
    checks.database = "off";
  }

  try {
    const s = await statfs(process.cwd());
    checks.disk = s.bavail / s.blocks < DISK_MIN_FREE ? "fail" : "ok";
  } catch {
    checks.disk = "off";
  }

  const ok = !Object.values(checks).some((c) => c === "fail" || c === "stale");
  return Response.json(
    { ok, checks, at: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
