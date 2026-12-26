import bcrypt from 'bcrypt';
import { json, Router } from 'express';
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { AuthResponse, User } from '../shared/auth.ts';
import { createRateLimiter } from './rate-limit.ts';

const userColumns = 'id, email, name, role';
const bcryptRounds = 10;
// Missing accounts still pay the same bcrypt comparison cost.
const dummyHash = '$2b$10$eLGljXz1sf0ysfgtqJmHau7Cjn0lUEuxcRKbJxYfWRVuHSVdL0emK';
const issuer = 'krikbuzz-live';
const audience = 'krikbuzz-live';

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
});
const signup = credentials.extend({ name: z.string().trim().min(1).max(80) });
const userId = z.uuid();

export async function seedAdmin(pool: Pool, email?: string, password?: string) {
  if (!email && !password) return;
  const input = credentials.safeParse({ email, password });
  if (!input.success) throw new Error('Set a valid ADMIN_EMAIL and ADMIN_PASSWORD together.');

  const passwordHash = await bcrypt.hash(input.data.password, bcryptRounds);
  const result = await pool.query(`
    INSERT INTO krikbuzz.users (email, name, password_hash, role)
    VALUES ($1, 'Krikbuzz Admin', $2, 'admin')
    ON CONFLICT (lower(email)) DO UPDATE SET password_hash = EXCLUDED.password_hash
    WHERE users.role = 'admin'
  `, [input.data.email, passwordHash]);
  if (!result.rowCount) throw new Error('ADMIN_EMAIL already belongs to a fan account.');
}

export function createAuth(pool: Pool, jwtSecret: string) {
  const router = Router();
  const parseJson = json({ limit: '8kb' });
  const takeLogin = createRateLimiter(5, 60_000);

  function session(user: User): AuthResponse {
    const token = jwt.sign({ role: user.role }, jwtSecret, {
      algorithm: 'HS256', expiresIn: '12h', issuer, audience, subject: user.id,
    });
    return { token, user };
  }

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/signup', parseJson, async (request, response) => {
    const input = signup.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'Enter a name, valid email, and a password with at least 8 characters and at most 72 bytes.' });
      return;
    }

    const { email, name, password } = input.data;
    const passwordHash = await bcrypt.hash(password, bcryptRounds);
    const { rows: [user] } = await pool.query<User>(`
      INSERT INTO krikbuzz.users (email, name, password_hash)
      VALUES ($1, $2, $3)
      ON CONFLICT (lower(email)) DO NOTHING
      RETURNING ${userColumns}
    `, [email, name, passwordHash]);

    if (!user) {
      response.status(409).json({ error: 'That email already has an account.' });
      return;
    }
    response.status(201).json(session(user));
  });

  const limitLogin: RequestHandler = (request, response, next) => {
    const wait = takeLogin(request.ip ?? 'unknown');
    if (wait) {
      response.set('Retry-After', String(wait)).status(429).json({ error: 'Too many login attempts. Try again shortly.' });
      return;
    }
    next();
  };

  router.post('/login', limitLogin, parseJson, async (request, response) => {
    const input = credentials.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }

    const { email, password } = input.data;
    const { rows: [record] } = await pool.query<User & { passwordHash: string }>(`
      SELECT ${userColumns}, password_hash AS "passwordHash"
      FROM krikbuzz.users WHERE lower(email) = $1
    `, [email]);
    if (!(await bcrypt.compare(password, record?.passwordHash ?? dummyHash)) || !record) {
      response.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const { passwordHash: _passwordHash, ...user } = record;
    response.json(session(user));
  });

  const authenticate: RequestHandler = async (request, response, next) => {
    const token = /^Bearer (\S+)$/i.exec(request.get('Authorization') ?? '')?.[1];
    let id: string | undefined;

    if (token) {
      try {
        const claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'], issuer, audience });
        if (typeof claims !== 'string') id = userId.safeParse(claims.sub).data;
      } catch {
        // Invalid and expired tokens use the same response.
      }
    }

    const result = id && await pool.query<User>(`
      SELECT ${userColumns} FROM krikbuzz.users WHERE id = $1
    `, [id]);
    const user = result ? result.rows[0] : undefined;
    if (!user) {
      response.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    response.locals.user = user;
    next();
  };

  const requireAdmin: RequestHandler = (_request, response, next) => {
    if (response.locals.user?.role !== 'admin') {
      response.status(403).json({ error: 'Admin access is required.' });
      return;
    }
    next();
  };

  return { router, authenticate, requireAdmin };
}
