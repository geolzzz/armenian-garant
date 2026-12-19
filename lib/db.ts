import "server-only";

import { Pool } from "pg";

// One PostgreSQL pool per server process (step 15): acts and search (DATA_SOURCE=pg), accounts.
const g = globalThis as { __pgPool?: Pool };

export function db(): Pool {
  g.__pgPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
  });
  return g.__pgPool;
}

/** Whether a database is configured (accounts need one; acts may come from files). */
export const hasDatabase = () => Boolean(process.env.DATABASE_URL);
