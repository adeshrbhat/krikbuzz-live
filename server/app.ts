import { fileURLToPath } from 'node:url';
import express from 'express';
import type { HealthResponse } from '../shared/health.ts';

export const app = express();
app.disable('x-powered-by');

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' } satisfies HealthResponse);
});

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'Not found' });
});
app.use(express.static(fileURLToPath(new URL('../dist/client/', import.meta.url))));
