import { createServer } from 'node:http';
import { Pool } from 'pg';
import { createApp } from './app.ts';
import { seedAdmin } from './auth.ts';
import { createCommentary } from './commentary.ts';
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
const llm = createLlm(process.env);
const hasProvider = (process.env.GROQ_MODEL && process.env.GROQ_API_KEY) ||
  (process.env.GEMINI_MODEL && process.env.GEMINI_API_KEY);
const commentary = createCommentary(pool, hasProvider ? llm : undefined);
const hub = attachBallHub(server, (matchId, since) => listBalls(pool, matchId, since, commentary.lineFor));
const simulator = createSimulator(pool, (ball, leaderboard) => {
  commentary.remember(ball);
  hub.publish('demo', { ...ball, commentary: commentary.lineFor(ball) });
  if (leaderboard) hub.publishLeaderboard('demo', leaderboard);
});
server.on('request', createApp(pool, {
  jwtSecret, advance: simulator.advance, enqueue: simulator.enqueue, behindRenderProxy: process.env.RENDER === 'true',
  llm, publishChat: hub.publishChat, commentaryFor: commentary.lineFor,
}));
server.listen(port, '0.0.0.0', () => {
  console.log(`Krikbuzz Live listening on port ${port}`);
});
const stopSimulator = simulator.start();
const stopCommentary = commentary.start((seq, line) => hub.publishCommentary('demo', seq, line));

function shutdown() {
  if (!server.listening) return;
  stopSimulator();
  stopCommentary();
  hub.close();
  server.close(() => void pool.end());
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
