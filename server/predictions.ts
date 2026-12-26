import type { Pool, PoolClient } from 'pg';
import { predictionBuckets, predictionPoints } from '../shared/predictions.ts';
import type { LeaderboardResponse, Prediction } from '../shared/predictions.ts';
import type { Ball } from '../shared/cricket.ts';

export async function listLeaderboard(db: Pool | PoolClient, matchId: string): Promise<LeaderboardResponse | null> {
  const { rows } = await db.query<LeaderboardResponse>(`
    SELECT COALESCE((
      SELECT json_agg(row_to_json(totals) ORDER BY totals.points DESC, totals."userId")
      FROM (
        SELECT u.id AS "userId", u.name, SUM(p.points) AS points
        FROM krikbuzz.predictions AS p JOIN krikbuzz.users AS u ON u.id = p.user_id
        WHERE p.match_id = m.id AND p.points IS NOT NULL AND NOT p.voided
        GROUP BY u.id
      ) AS totals
    ), '[]'::json) AS leaderboard
    FROM krikbuzz.matches AS m WHERE m.id = $1
  `, [matchId]);
  return rows[0] ?? null;
}

export async function insertPrediction(client: PoolClient, matchId: string, userId: string, pick: Prediction) {
  const result = await client.query(`
    INSERT INTO krikbuzz.predictions (match_id, cycle, innings, over_number, user_id, bucket)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING
  `, [matchId, pick.cycle, pick.innings, pick.over, userId, pick.bucket]);
  return result.rowCount === 1;
}

export async function settleOver(client: PoolClient, matchId: string, ball: Ball, next: Ball) {
  const inningsEnded = ball.innings !== next.innings || ball.cycle !== next.cycle;
  if (!inningsEnded && ball.over === next.over) return;
  const position = [matchId, ball.cycle, ball.innings, ball.over];

  if (inningsEnded) {
    await client.query(`
      UPDATE krikbuzz.predictions SET voided = true
      WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number > $4
        AND points IS NULL AND NOT voided
    `, position);
  }

  const pending = await client.query(`
    SELECT 1 FROM krikbuzz.predictions
    WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
      AND points IS NULL AND NOT voided LIMIT 1
  `, position);
  if (!pending.rowCount) return;

  const { rows: [total] } = await client.query<{ runs: number }>(`
    SELECT SUM(bat_runs + extra_runs)::int AS runs FROM krikbuzz.balls
    WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
  `, position);
  const points = predictionBuckets.map((bucket) => predictionPoints(bucket, total.runs));
  const result = await client.query(`
    UPDATE krikbuzz.predictions SET points = CASE bucket
      WHEN '0-5' THEN $5::smallint WHEN '6-10' THEN $6::smallint ELSE $7::smallint END
    WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
      AND points IS NULL AND NOT voided
  `, [...position, ...points]);
  if (result.rowCount) return (await listLeaderboard(client, matchId)) ?? undefined;
}
