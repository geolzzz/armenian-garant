-- Step 15, stage 5: the daily update (scripts/worker/daily.py). One row per step of a run; a run
-- that failed is continued by the next start from the step that failed.
CREATE TABLE job_runs (
  id          bigserial PRIMARY KEY,
  run_id      text NOT NULL,
  step        text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed', 'skipped')),
  detail      jsonb NOT NULL DEFAULT '{}',
  error       text
);
CREATE INDEX job_runs_run ON job_runs (run_id, id);
CREATE INDEX job_runs_started ON job_runs (started_at);

-- Small values the worker keeps between runs (where the crawl of new ids stopped, ...).
CREATE TABLE worker_state (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
