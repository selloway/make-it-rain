/**
 * Make It Rain API — Express app factory.
 *
 * Split from index.ts so tests can import the app without starting a
 * server. CORS origin comes from FRONTEND_URL (default
 * http://localhost:5173 for local dev); the Render static site URL is
 * set via FRONTEND_URL in render.yaml.
 */
import express, { type Express } from 'express';
import cors from 'cors';
import { getPool } from './db.js';
import { apiErrorHandler, createApiRouter } from './routes.js';

export function createApp(): Express {
  const app = express();
  const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173';
  app.use(cors({ origin: frontendUrl }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    let db = 'unknown';
    try {
      await getPool().query('SELECT 1');
      db = 'ok';
    } catch {
      db = 'unavailable';
    }
    res.json({ service: 'make-it-rain-api', status: 'ok', db });
  });

  app.use('/api', createApiRouter());

  // Unknown routes under /api still get JSON, not Express's HTML 404.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use(apiErrorHandler);
  return app;
}
