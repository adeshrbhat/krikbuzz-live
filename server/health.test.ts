import request from 'supertest';
import { expect, test } from 'vitest';
import { app } from './app.ts';

test('GET /api/health returns the exact health contract', async () => {
  const response = await request(app).get('/api/health');

  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toMatch(/^application\/json\b/);
  expect(response.body).toEqual({ status: 'ok' });
});
