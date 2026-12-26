import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, describe, expect, test } from 'vitest';
import type { Ball } from '../shared/cricket.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import { createApp } from './app.ts';
import { nextDemoBall } from './demo-match.ts';
import { createSimulator } from './simulator.ts';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('match persistence and API on disposable PostgreSQL', () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const restartedPool = new Pool({ connectionString: testDatabaseUrl });
  const simulator = createSimulator(pool);
  const restarted = createSimulator(restartedPool);
  const api = request(createApp(pool, { jwtSecret: 'match-test-only', advance: simulator.advance }));
  afterAll(() => Promise.all([pool.end(), restartedPool.end()]));

  test('returns the live demo and replays committed deliveries after rollback and restart', async () => {
    const listing = await api.get('/api/matches').expect(200);
    expect(listing.body.matches).toContainEqual(expect.objectContaining({
      id: 'demo', status: 'live', lastSeq: 0, cycleStartSeq: 1,
    }));
    expect((await api.get('/api/matches/demo/balls').expect(200)).body).toEqual({ balls: [] });

    const [first] = await simulator.advance();
    expect(first).toEqual(nextDemoBall(undefined));

    await pool.query('ALTER TABLE krikbuzz.balls ADD CONSTRAINT test_reject_seq_two CHECK (seq <> 2)');
    try {
      await expect(simulator.advance()).rejects.toMatchObject({ code: '23514' });
    } finally {
      await pool.query('ALTER TABLE krikbuzz.balls DROP CONSTRAINT test_reject_seq_two');
    }
    expect((await api.get('/api/matches/demo/balls?since=1').expect(200)).body).toEqual({ balls: [] });

    const [second] = await simulator.advance();
    expect(second).toEqual(nextDemoBall(first));

    const writes = await Promise.all([restarted.advance(2), simulator.advance()]);
    const resumed = writes.flat().sort((a, b) => a.seq - b.seq);
    let previous = second;
    for (const ball of resumed) {
      expect(ball).toEqual(nextDemoBall(previous));
      previous = ball;
    }

    const delivered = [first, second, ...resumed];
    const replay = await api.get('/api/matches/demo/balls?since=2').expect(200);
    expect(replay.body).toEqual({ balls: resumed });
    expect((await api.get('/api/matches/demo/balls').expect(200)).body).toEqual({ balls: delivered });
    expect((await api.get('/api/matches/demo/balls?since=9007199254740991').expect(200)).body).toEqual({ balls: [] });
    await api.get('/api/matches/unknown/balls').expect(404);
    for (const since of ['-1', '1.5', '', '9007199254740992', '1&since=2']) {
      await api.get(`/api/matches/demo/balls?since=${since}`).expect(400);
    }
    expect((await api.get('/api/matches').expect(200)).body.matches).toContainEqual(expect.objectContaining({
      id: 'demo', lastSeq: previous.seq, scorecard: computeScorecard(delivered),
    }));
  });

  test('keeps 5,000 recent balls and every ball in the active cycle', async () => {
    // Fill old history in one statement. The final synthetic row has a valid seeded match position.
    const first = nextDemoBall(undefined);
    await pool.query(`
      INSERT INTO krikbuzz.balls (
        match_id, seq, cycle, innings, over_number, delivery, legal, batter, bowler,
        bat_runs, extra_runs, extra_type, wicket_type, player_out
      )
      SELECT 'demo', seq, seq, 1, 1, 1, $1, $2, $3, $4, $5, $6, $7, $8
      FROM generate_series(1, 5002) AS seq
      ON CONFLICT (match_id, seq) DO NOTHING
    `, [first.legal, first.batter, first.bowler, first.batRuns, first.extraRuns,
      first.extraType, first.wicketType, first.playerOut]);

    const previous = { ...first, seq: 5002, cycle: 5002 };
    const [saved] = await restarted.advance();
    expect(saved).toEqual(nextDemoBall(previous));
    const response = await api.get('/api/matches/demo/balls?since=1').expect(200);
    const balls: Ball[] = response.body.balls;
    expect(balls).toHaveLength(5_000);
    expect(balls[0].seq).toBe(4);
    expect(balls.slice(-2)).toEqual([previous, saved]);
    expect((await api.get('/api/matches').expect(200)).body.matches).toContainEqual(expect.objectContaining({
      id: 'demo', cycleStartSeq: 5002, lastSeq: 5003, scorecard: computeScorecard([previous, saved]),
    }));
  });
});
