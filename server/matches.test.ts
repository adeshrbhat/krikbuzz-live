import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Ball } from '../shared/cricket.ts';
import type { PredictionBucket } from '../shared/predictions.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import { createApp } from './app.ts';
import { nextDemoBall } from './demo-match.ts';
import { settleOver } from './predictions.ts';
import { createSimulator } from './simulator.ts';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('match persistence and API on disposable PostgreSQL', () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const restartedPool = new Pool({ connectionString: testDatabaseUrl });
  const broadcast = vi.fn();
  const simulator = createSimulator(pool, broadcast);
  const restarted = createSimulator(restartedPool);
  const api = request(createApp(pool, {
    jwtSecret: 'match-test-only', advance: simulator.advance, enqueue: simulator.enqueue,
  }));
  beforeEach(async () => {
    await pool.query("DELETE FROM krikbuzz.predictions WHERE match_id = 'demo'; DELETE FROM krikbuzz.balls WHERE match_id = 'demo'");
  });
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

  test('locks on an illegal first delivery, scores extras and partial overs, and voids unplayed overs', async () => {
    const cycle = 1;
    const path = '/api/matches/demo/predictions';
    const leaders = '/api/matches/demo/leaderboard';
    const fans = await Promise.all(['Mira', 'Arun', 'Jean'].map(async (name) => {
      const { body } = await api.post('/api/auth/signup').send({
        name, email: `${name.toLowerCase()}-predictions@example.com`, password: 'test-password-only',
      }).expect(201);
      return body as { token: string; user: { id: string; name: string } };
    }));

    function pick(fan: number, innings: number, over: number, bucket: PredictionBucket) {
      return api.post(path).set('Authorization', `Bearer ${fans[fan].token}`).send({ innings, over, bucket });
    }

    await api.post(path).send({ innings: 1, over: 2, bucket: '0-5' }).expect(401);
    await pick(0, 1, 0, '0-5').expect(400);
    await pick(0, 1, 10, '0-5').expect(400);
    await api.post('/api/matches/unknown/predictions').set('Authorization', `Bearer ${fans[0].token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' }).expect(404);
    await api.get('/api/matches/unknown/leaderboard').expect(404);
    expect((await api.get(leaders).expect(200)).body).toEqual({ leaderboard: [] });

    await simulator.advance(54);
    const duplicates = await Promise.all([pick(0, 1, 10, '11+'), pick(0, 1, 10, '11+')]);
    expect(duplicates.map(({ status }) => status).sort()).toEqual([201, 409]);
    const [wide] = await restarted.advance();
    expect(wide).toMatchObject({ innings: 1, over: 10, delivery: 1, legal: false });
    await pick(1, 1, 10, '6-10').expect(409);
    await simulator.advance(6);

    // Over 15 has five runs off the bat and one extra, crossing a bucket boundary.
    await simulator.advance(26);
    expect((await pick(1, 1, 15, '6-10').expect(201)).body).toEqual({
      prediction: { cycle, innings: 1, over: 15, bucket: '6-10' },
    });
    await pick(2, 1, 15, '11+').expect(201);
    await simulator.advance(5);
    await pool.query('ALTER TABLE krikbuzz.predictions ADD CONSTRAINT test_reject_settlement CHECK (over_number <> 15 OR points IS NULL)');
    try {
      await expect(simulator.advance()).rejects.toMatchObject({ code: '23514' });
      expect((await api.get('/api/matches/demo/balls?since=92').expect(200)).body.balls).toEqual([]);
    } finally {
      await pool.query('ALTER TABLE krikbuzz.predictions DROP CONSTRAINT test_reject_settlement');
    }
    await simulator.advance();
    const tied = fans.slice(0, 2).map(({ user }) => ({ userId: user.id, name: user.name, points: 10 }))
      .sort((a, b) => a.userId.localeCompare(b.userId));
    const scored = { leaderboard: [...tied, { userId: fans[2].user.id, name: 'Jean', points: 3 }] };
    expect((await api.get(leaders).expect(200)).body).toEqual(scored);
    const [closingBall, event] = broadcast.mock.lastCall!;
    expect(event).toEqual(scored);
    const client = await pool.connect();
    try {
      expect(await settleOver(client, 'demo', closingBall, nextDemoBall(closingBall))).toBeUndefined();
    } finally {
      client.release();
    }
    expect((await api.get(leaders).expect(200)).body).toEqual(scored);

    await simulator.advance(25);
    await pick(0, 1, 20, '0-5').expect(201);
    await simulator.advance();
    await pick(1, 2, 1, '0-5').expect(201);
    await simulator.advance(110);
    await pick(0, 2, 18, '0-5').expect(201);
    await simulator.advance();
    await pick(0, 2, 19, '11+').expect(201);
    await simulator.advance(3);
    expect((await pick(0, 1, 1, '0-5').expect(201)).body.prediction.cycle).toBe(cycle + 1);
    const { rows } = await pool.query(`
      SELECT innings, over_number AS "over", points, voided FROM krikbuzz.predictions
      WHERE user_id = $1 AND cycle = $2 ORDER BY innings, over_number
    `, [fans[0].user.id, cycle]);
    expect(rows).toEqual([
      { innings: 1, over: 10, points: 10, voided: false },
      { innings: 1, over: 20, points: 10, voided: false },
      { innings: 2, over: 18, points: 10, voided: false },
      { innings: 2, over: 19, points: null, voided: true },
    ]);
    expect((await api.get(leaders).expect(200)).body.leaderboard[0]).toEqual({
      userId: fans[0].user.id, name: 'Mira', points: 30,
    });
  }, 15_000);
});
