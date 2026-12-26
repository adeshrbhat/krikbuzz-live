import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, expect, test } from 'vitest';
import { createApp } from './app.ts';

const pool = new Pool();
afterAll(() => pool.end());

test('GET /api/health returns the exact health contract', async () => {
  const before = Date.now();
  const response = await request(createApp(pool, {
    jwtSecret: 'health-test-only', advance: async () => [], enqueue: (work) => work(),
  }))
    .get('/api/health');

  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toMatch(/^application\/json\b/);
  expect(response.body).toEqual({ status: 'ok' });
  const timestamp = Number(response.headers['x-server-time']);
  expect(timestamp).toBeGreaterThanOrEqual(before);
  expect(timestamp).toBeLessThanOrEqual(Date.now());
});
