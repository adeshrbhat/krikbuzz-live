import { expect, test } from 'vitest';
import { nextPredictionTarget, predictionBuckets, predictionPoints } from '../shared/predictions.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import { nextDemoBall } from './demo-match.ts';
import type { Ball } from '../shared/cricket.ts';

test('scores exact, adjacent and opposite buckets at each boundary', () => {
  expect([0, 5, 6, 10, 11, 20].map((runs) => predictionBuckets.map((bucket) => predictionPoints(bucket, runs))))
    .toEqual([[10, 3, 0], [10, 3, 0], [3, 10, 3], [3, 10, 3], [0, 3, 10], [0, 3, 10]]);
});

test('opens the first over and switches to the next innings during over twenty', () => {
  const balls: Ball[] = [];
  const target = () => nextPredictionTarget(balls.at(-1), computeScorecard(balls));
  expect(target()).toEqual({ cycle: 1, innings: 1, over: 1 });
  while (balls.at(-1)?.over !== 20) balls.push(nextDemoBall(balls.at(-1)));
  expect(target()).toEqual({ cycle: 1, innings: 2, over: 1 });
  while (balls.at(-1)?.seq !== 233) balls.push(nextDemoBall(balls.at(-1)));
  expect(target()).toEqual({ cycle: 2, innings: 1, over: 1 });
});
