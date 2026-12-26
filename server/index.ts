import { Pool } from 'pg';
import { createApp } from './app.ts';
import { createSimulator } from './simulator.ts';

const port = Number(process.env.PORT ?? 3000);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL before starting Krikbuzz Live.');

const pool = new Pool({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 5_000 });
pool.on('error', (error) => console.error('Idle database connection failed.', 'code' in error ? error.code : error.name));
const stopSimulator = createSimulator(pool).start();
const server = createApp(pool).listen(port, '0.0.0.0', () => {
  console.log(`Krikbuzz Live listening on port ${port}`);
});

function shutdown() {
  if (!server.listening) return;
  stopSimulator();
  server.close(() => void pool.end());
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
