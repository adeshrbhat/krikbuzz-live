import type { Ball, Scorecard } from './cricket.ts';

export const predictionBuckets = ['0-5', '6-10', '11+'] as const;
export type PredictionBucket = typeof predictionBuckets[number];
export type PredictionTarget = Pick<Ball, 'cycle' | 'innings' | 'over'>;
export type Prediction = PredictionTarget & { bucket: PredictionBucket };
export type LeaderboardResponse = { leaderboard: { userId: string; name: string; points: number }[] };
export type LeaderboardMessage = LeaderboardResponse & { type: 'leaderboard'; matchId: string };

export function nextPredictionTarget(latest: Ball | undefined, scorecard: Scorecard): PredictionTarget {
  if (!latest) return { cycle: 1, innings: 1, over: 1 };
  const { cycle, innings, over } = latest;
  const score = scorecard.innings.at(-1)!;
  const inningsEnded = score.wickets === 10 || score.legalBalls === 120 ||
    (scorecard.target !== null && score.runs >= scorecard.target);

  if (inningsEnded || over === 20) {
    return innings === 1 ? { cycle, innings: 2, over: 1 } : { cycle: cycle + 1, innings: 1, over: 1 };
  }
  return { cycle, innings, over: over + 1 };
}

export function predictionPoints(bucket: PredictionBucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10, 3, 0][Math.abs(predictionBuckets.indexOf(bucket) - actual)];
}
