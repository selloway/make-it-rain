/**
 * Postgres connection pool. DATABASE_URL is supplied by the environment
 * (Render: the make-it-rain-db database; locally: a .env file).
 * Phase 1 only wires the pool — no queries run against it yet.
 */
import { Pool } from 'pg';

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set.');
    }
    pool = new Pool({ connectionString, max: 10 });
    pool.on('error', (err) => {
      console.error('Unexpected pg pool error', err);
    });
  }
  return pool;
}

/** Close the pool (used by the test suite so vitest can exit). */
export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = undefined;
    await p.end();
  }
}
