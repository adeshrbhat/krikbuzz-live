import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { seedAdmin } from './auth.ts';
import { nextDemoBall } from './demo-match.ts';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const jwtSecret = 'krikbuzz-disposable-auth-test-secret';
const password = 'test-password-only';
const fanEmail = 'fan@example.com';
const adminEmail = 'admin@example.com';

describe.skipIf(!testDatabaseUrl)('auth and roles on disposable PostgreSQL', () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  let latest = nextDemoBall(undefined);
  const advance = vi.fn(async (count: number) => Array.from({ length: count }, () => {
    latest = nextDemoBall(latest);
    return latest;
  }));
  const options = { jwtSecret, advance, enqueue: <T,>(work: () => Promise<T>) => work() };
  const api = request(createApp(pool, options));
  afterAll(() => pool.end());

  test('validates fan signup, signs in with email normalization, and blocks fan simulation', async () => {
    const result = await api.post('/api/auth/signup')
      .send({ name: ' Sample Fan ', email: ' Fan@Example.com ', password, role: 'admin' })
      .expect(201);
    expect(result.body).toEqual({
      token: expect.any(String),
      user: { id: expect.any(String), email: fanEmail, name: 'Sample Fan', role: 'fan' },
    });
    expect(result.headers['cache-control']).toBe('no-store');
    const { rows: [account] } = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM krikbuzz.users WHERE email = $1', [fanEmail],
    );
    expect(account.password_hash).not.toBe(password);
    expect(await bcrypt.compare(password, account.password_hash)).toBe(true);
    await api.post('/api/auth/signup').send({ name: 'Duplicate', email: 'FAN@EXAMPLE.COM', password }).expect(409);
    await api.post('/api/auth/signup').send({ name: 'Sample', email: 'bad', password }).expect(400);
    await api.post('/api/auth/signup')
      .send({ name: 'Sample', email: 'long@example.com', password: 'é'.repeat(37) }).expect(400);
    await api.post('/api/auth/signup').type('json').send('{').expect(400);

    const { body } = await api.post('/api/auth/login').send({ email: 'FAN@example.com', password }).expect(200);
    expect(body.user).toEqual(result.body.user);
    const wrong = await api.post('/api/auth/login').send({ email: fanEmail, password: 'wrong-password' }).expect(401);
    const missing = await api.post('/api/auth/login').send({ email: 'missing@example.com', password }).expect(401);
    expect(wrong.body).toEqual(missing.body);
    await api.post('/api/matches/demo/simulate').set('Authorization', `Bearer ${body.token}`).expect(403);
    await expect(seedAdmin(pool, fanEmail, password)).rejects.toThrow('belongs to a fan');
  });

  test('seeds an admin, validates bearer access and advances the requested deliveries', async () => {
    await seedAdmin(pool, 'ADMIN@example.com', 'previous-admin-password');
    await seedAdmin(pool, adminEmail, password);
    const { body } = await api.post('/api/auth/login').send({ email: adminEmail, password }).expect(200);
    expect(body.user).toMatchObject({ email: adminEmail, role: 'admin' });

    const expired = jwt.sign({ role: 'admin' }, jwtSecret, {
      subject: body.user.id, issuer: 'krikbuzz-live', audience: 'krikbuzz-live', expiresIn: -1,
    });
    const simulate = () => api.post('/api/matches/demo/simulate').set('Authorization', `Bearer ${body.token}`);
    await api.post('/api/matches/demo/simulate').expect(401);
    await api.post('/api/matches/demo/simulate').set('Authorization', 'Bearer invalid').expect(401);
    await api.post('/api/matches/demo/simulate').set('Authorization', `Bearer ${expired}`).expect(401);
    for (const count of [0, 31, 1.5, '2', null]) await simulate().send({ count }).expect(400);
    await simulate().type('text').send('count=1').expect(400);
    await api.post('/api/matches/unknown/simulate').set('Authorization', `Bearer ${body.token}`).expect(404);
    expect((await simulate().expect(200)).body.balls).toHaveLength(1);
    expect((await simulate().send({ count: 30 }).expect(200)).body.balls).toHaveLength(30);
    expect(advance.mock.calls).toEqual([[1], [30]]);
  });

  test('rate-limits the sixth login attempt from the same client', async () => {
    const limitedApi = request(createApp(pool, options));
    for (let attempt = 0; attempt < 5; attempt++) {
      await limitedApi.post('/api/auth/login').send({ email: 'unknown@example.com', password }).expect(401);
    }
    const result = await limitedApi.post('/api/auth/login').send({ email: 'unknown@example.com', password }).expect(429);
    expect(Number(result.headers['retry-after'])).toBeGreaterThan(0);
  });
});
