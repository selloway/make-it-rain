/**
 * Make It Rain API — server entry point.
 *
 * Auth, trips, months, paystubs and import live in routes.ts; the app
 * factory is in app.ts so tests can import it without listening.
 */
import 'dotenv/config';
import { createApp } from './app.js';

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
