import { Pool } from 'pg';
import { expect, test, vi } from 'vitest';
import { commentaryChoices, templateCommentary } from '../shared/commentary.ts';
import { createCommentary, generateCommentary } from './commentary.ts';
import { demoDeliveries, nextDemoBall } from './demo-match.ts';
import { createLlm } from './llm.ts';

const env = { GROQ_API_KEY: 'test-key', GROQ_MODEL: 'test-model' };
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const batch = demoDeliveries.slice(0, 20).map((ball) => ({ ...ball, choices: commentaryChoices(ball) }));

function providerResponse(lines: string[]) {
  return Response.json({ choices: [{ message: { content: JSON.stringify({ lines }) } }] });
}

test('accepts matching lines and rejects fabricated runs or outcomes in a commentary batch', async () => {
  const lines = batch.map((ball) => ball.choices[1]);
  lines[0] = 'The batter scores 99 runs.';
  lines[1] = 'The bowler takes a wicket and wins the match.';
  const request = vi.fn<typeof fetch>(async () => providerResponse(lines));
  const accepted = await generateCommentary(batch, createLlm(env, request));
  expect(accepted).toHaveLength(18);
  expect(accepted.map(({ line }) => line)).toEqual(lines.slice(2));
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
  expect(body.max_completion_tokens).toBe(1_500);
});

test.skipIf(!testDatabaseUrl)('serves a template while generation waits and reuses the persisted line across cycles and restarts', async () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  let release!: (response: Response) => void;
  const request = vi.fn<typeof fetch>(() => new Promise((resolve) => { release = resolve; }));
  const commentary = createCommentary(pool, createLlm(env, request));
  const first = nextDemoBall(undefined);
  const updates = vi.fn();
  const stop = commentary.start(updates);
  let stopRestarted = () => {};
  try {
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    commentary.remember(first);
    expect(commentary.lineFor(first)).toEqual(templateCommentary(first));
    expect(updates).not.toHaveBeenCalled();

    const lines = batch.map((ball) => ball.choices[1]);
    release(providerResponse(lines));
    await vi.waitFor(() => expect(updates).toHaveBeenCalledWith(first.seq, lines[0]));
    expect(commentary.lineFor(first)).toEqual(lines[0]);
    const { rows: [count] } = await pool.query("SELECT count(*)::int AS total FROM krikbuzz.commentary_cache WHERE match_id = 'demo'");
    expect(count.total).toBe(20);
    stop();

    const restarted = createCommentary(pool);
    const repeated = { ...first, cycle: 2, seq: 234 };
    stopRestarted = restarted.start();
    await vi.waitFor(() => expect(restarted.lineFor(repeated)).toEqual(lines[0]));
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    stopRestarted();
    await pool.end();
  }
});
