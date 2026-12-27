import type { Pool, PoolClient } from 'pg';
import type { Ball, BallsResponse, MatchesResponse } from '../shared/cricket.ts';
import { templateCommentary } from '../shared/commentary.ts';
import { nextPredictionTarget } from '../shared/predictions.ts';
import type { Prediction } from '../shared/predictions.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import { nextDemoBall } from './demo-match.ts';
import { insertPrediction, settleOver } from './predictions.ts';

const demoId = 'demo';
const retention = 5_000;
const ballColumns = `
  seq, cycle, innings, over_number AS "over", delivery, legal, batter, bowler,
  bat_runs AS "batRuns", extra_runs AS "extraRuns", extra_type AS "extraType",
  wicket_type AS "wicketType", player_out AS "playerOut"
`;

type MatchRow = { id: string; homeTeam: string; awayTeam: string; status: string; balls: Ball[] | null };

async function readMatchSnapshots(pool: Pool, matchId: string | null, previousCycles = 0) {
  const { rows } = await pool.query<MatchRow>(`
    SELECT m.id, m.home_team AS "homeTeam", m.away_team AS "awayTeam", m.status,
      (SELECT json_agg(ball ORDER BY seq) FROM (
        SELECT ${ballColumns} FROM krikbuzz.balls
        WHERE match_id = m.id AND cycle >= (
          SELECT cycle FROM krikbuzz.balls WHERE match_id = m.id ORDER BY seq DESC LIMIT 1
        ) - $2::int
      ) AS ball) AS balls
    FROM krikbuzz.matches AS m
    WHERE $1::text IS NULL OR m.id = $1
    ORDER BY m.id
  `, [matchId, previousCycles]);
  return rows;
}

export async function readMatchSnapshot(pool: Pool, matchId: string, previousCycles = 0) {
  return (await readMatchSnapshots(pool, matchId, previousCycles))[0];
}

export async function listMatches(pool: Pool): Promise<MatchesResponse> {
  const rows = await readMatchSnapshots(pool, null);
  return {
    matches: rows.map(({ balls, ...match }) => ({
      ...match,
      cycleStartSeq: balls?.[0]?.seq ?? 1,
      lastSeq: balls?.at(-1)?.seq ?? 0,
      scorecard: computeScorecard(balls ?? []),
    })),
  };
}

export async function listBalls(
  pool: Pool, matchId: string, since: number, commentaryFor: (ball: Ball) => string = templateCommentary,
): Promise<BallsResponse | null> {
  const { rows } = await pool.query<{ balls: Ball[] | null }>(`
    SELECT (SELECT json_agg(ball ORDER BY seq) FROM (
      SELECT ${ballColumns} FROM krikbuzz.balls
      WHERE match_id = m.id AND seq > $2::bigint
    ) AS ball) AS balls
    FROM krikbuzz.matches AS m
    WHERE m.id = $1
  `, [matchId, since]);

  return rows[0] ? { balls: (rows[0].balls ?? []).map((ball) => ({ ...ball, commentary: commentaryFor(ball) })) } : null;
}

async function withDemoMatchLock<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  let discard = false;

  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    // Serialize simulation and picks while allowing foreign-key checks from the commentary cache.
    const match = await client.query('SELECT id FROM krikbuzz.matches WHERE id = $1 FOR NO KEY UPDATE', [demoId]);
    if (!match.rowCount) throw new Error('The demo match is missing. Apply the database migrations.');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function submitDemoPrediction(pool: Pool, userId: string, input: Omit<Prediction, 'cycle'>) {
  return withDemoMatchLock(pool, async (client) => {
    const { rows: balls } = await client.query<Ball>(`
      SELECT ${ballColumns} FROM krikbuzz.balls
      WHERE match_id = $1 AND cycle = (
        SELECT cycle FROM krikbuzz.balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1
      ) ORDER BY seq
    `, [demoId]);
    const latest = balls.at(-1);
    const target = nextPredictionTarget(latest, computeScorecard(balls));
    if (input.innings !== target.innings || input.over !== target.over) {
      const closed = (latest && latest.cycle < target.cycle) || input.innings < target.innings ||
        (input.innings === target.innings && input.over < target.over);
      return closed
        ? { status: 409, body: { error: 'That over is locked.' } }
        : { status: 400, body: { error: 'Choose the next over available for predictions.' } };
    }

    const prediction: Prediction = { ...target, bucket: input.bucket };
    const inserted = await insertPrediction(client, demoId, userId, prediction);
    return inserted
      ? { status: 201, body: { prediction } }
      : { status: 409, body: { error: 'You already predicted that over.' } };
  });
}

export function appendDemoBall(pool: Pool) {
  return withDemoMatchLock(pool, async (client) => {
    const { rows } = await client.query<Ball>(`
      SELECT ${ballColumns} FROM krikbuzz.balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1
    `, [demoId]);
    const ball = nextDemoBall(rows[0]);
    await client.query(`
      INSERT INTO krikbuzz.balls (
        match_id, seq, cycle, innings, over_number, delivery, legal, batter, bowler,
        bat_runs, extra_runs, extra_type, wicket_type, player_out
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
    `, [
      demoId, ball.seq, ball.cycle, ball.innings, ball.over, ball.delivery, ball.legal, ball.batter,
      ball.bowler, ball.batRuns, ball.extraRuns, ball.extraType, ball.wicketType, ball.playerOut,
    ]);

    if (ball.seq > retention) {
      await client.query(`
        DELETE FROM krikbuzz.balls WHERE match_id = $1 AND seq <= $2 AND cycle < $3
      `, [demoId, ball.seq - retention, ball.cycle]);
    }

    const leaderboard = await settleOver(client, demoId, ball, nextDemoBall(ball));
    return { ball, leaderboard };
  });
}
