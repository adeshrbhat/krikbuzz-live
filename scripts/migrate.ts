import { readdir, readFile } from 'node:fs/promises';
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL before running migrations.');

const directory = new URL('../server/migrations/', import.meta.url);
const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });

try {
  await client.connect();
  await client.query('BEGIN');
  // Serialize concurrent runners, including the first creation of the migration ledger.
  await client.query('SELECT pg_advisory_xact_lock(530915327, 1)');
  await client.query('CREATE SCHEMA IF NOT EXISTS krikbuzz');
  await client.query(`
    CREATE TABLE IF NOT EXISTS krikbuzz.schema_migrations (
      filename text PRIMARY KEY
    )
  `);

  const { rows } = await client.query<{ filename: string }>(
    'SELECT filename FROM krikbuzz.schema_migrations',
  );
  const applied = new Set(rows.map(({ filename }) => filename));
  const pending = files.filter((filename) => !applied.has(filename));

  for (const filename of pending) {
    await client.query(await readFile(new URL(filename, directory), 'utf8'));
    await client.query('INSERT INTO krikbuzz.schema_migrations (filename) VALUES ($1)', [filename]);
  }

  await client.query('COMMIT');
  console.log(pending.length ? `Applied ${pending.join(', ')}` : 'Database is up to date.');
} finally {
  await client.end();
}
