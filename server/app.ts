import { fileURLToPath } from 'node:url';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import type { Pool } from 'pg';
import type { HealthResponse } from '../shared/health.ts';
import { listBalls, listMatches } from './matches.ts';
import { parseReplayCursor } from './replay-cursor.ts';

export function createApp(pool: Pool) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_request, response) => {
    response.set('X-Server-Time', String(Date.now()));
    response.json({ status: 'ok' } satisfies HealthResponse);
  });

  app.get('/api/matches', async (_request, response) => {
    response.json(await listMatches(pool));
  });

  app.get('/api/matches/:id/balls', async (request, response) => {
    const since = request.query.since === undefined ? 0 : parseReplayCursor(request.query.since);
    if (since === null) {
      response.status(400).json({ error: 'since must be a nonnegative integer' });
      return;
    }

    const result = await listBalls(pool, request.params.id, since);
    if (!result) {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json(result);
  });

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });
  const apiError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof URIError) {
      response.status(400).json({ error: 'Invalid URL' });
      return;
    }
    console.error('Could not read match data.', error?.code ?? '');
    response.status(503).json({ error: 'Match data is temporarily unavailable' });
  };
  app.use('/api', apiError);
  app.use(express.static(fileURLToPath(new URL('../dist/client/', import.meta.url))));
  return app;
}
