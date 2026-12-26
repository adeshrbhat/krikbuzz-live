import { createServer } from 'node:http';
import { Pool } from 'pg';
import { createApp } from './app.ts';
import { seedAdmin } from './auth.ts';
import { createLlm } from './llm.ts';
import { listBalls } from './matches.ts';
import { createSimulator } from './simulator.ts';
import { attachBallHub } from './websocket.ts';

const port = Number(process.env.PORT ?? 3000);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL before starting Krikbuzz Live.');
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('Set JWT_SECRET to a randomly generated secret of at least 32 bytes.');
}

const pool = new Pool({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 5_000 });
pool.on('error', (error) => console.error('Idle database connection failed.', 'code' in error ? error.code : error.name));
await seedAdmin(pool, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
const server = createServer();
const hub = attachBallHub(server, (matchId, since) => listBalls(pool, matchId, since));
const simulator = createSimulator(pool, (ball, leaderboard) => {
  hub.publish('demo', ball);
  if (leaderboard) hub.publishLeaderboard('demo', leaderboard);
});
server.on('request', createApp(pool, {
  jwtSecret, advance: simulator.advance, enqueue: simulator.enqueue, behindRenderProxy: process.env.RENDER === 'true',
  llm: createLlm(process.env), publishChat: hub.publishChat,
}));
server.listen(port, '0.0.0.0', () => {
  console.log(`Krikbuzz Live listening on port ${port}`);
});
const stopSimulator = simulator.start();

function shutdown() {
  if (!server.listening) return;
  stopSimulator();
  hub.close();
  server.close(() => void pool.end());
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
