/**
 * Make It Rain API — server entry point.
 *
 * Auth, trips, months, paystubs and import live in routes.ts; the app
 * factory is in app.ts so tests can import it without listening.
 *
 * Migrations run on startup when DATABASE_URL is set (they are
 * IF NOT EXISTS-guarded and idempotent), so a fresh deploy creates its
 * tables with no manual step. A migration failure stops the boot rather
 * than serving against a half-built schema.
 */
import 'dotenv/config';
import { createApp } from './app.js';
import { runMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl) {
  try {
    const applied = await runMigrations(databaseUrl);
    console.log(`migrations applied: ${applied.join(', ')}`);
  } catch (err) {
    console.error('migration failed:', (err as Error).message);
    process.exit(1);
  }
} else {
  console.log('DATABASE_URL not set; skipping migrations');
}

const app = createApp();

const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, () => {
  console.log(`make-it-rain-api listening on :${port}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
