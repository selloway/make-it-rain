/**
 * Make It Rain API — migration runner (Phase 2, contract §6).
 *
 * Runs migrations/0001_initial.sql then 0002_profiles_credits.sql, in
 * order, against DATABASE_URL via pg. Every statement is
 * `IF NOT EXISTS`-guarded, so re-running is safe (idempotent).
 *
 * Usage:
 *   npm run migrate          (compiled: node dist/migrate.js)
 *   DATABASE_URL=postgres://... npm run migrate
 *
 * On Render the migration runs once against the Render Postgres after
 * the Blueprint is created — see docs/DEPLOY.md.
 */
import 'dotenv/config';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Client } from 'pg';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function runMigrations(databaseUrl: string): Promise<string[]> {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  if (files.length === 0) throw new Error(`No migrations found in ${MIGRATIONS_DIR}.`);
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const applied: string[] = [];
    for (const file of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      await client.query(sql);
      applied.push(file);
    }
    return applied;
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  runMigrations(databaseUrl)
    .then((applied) => {
      for (const file of applied) console.log(`applied ${file}`);
      console.log('migrations complete.');
    })
    .catch((err) => {
      console.error('migration failed:', (err as Error).message);
      process.exit(1);
    });
}
