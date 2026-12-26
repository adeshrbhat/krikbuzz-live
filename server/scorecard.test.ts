import { expect, test } from 'vitest';
import type { Ball } from '../shared/cricket.ts';
import { computeScorecard } from '../shared/scorecard.ts';

function ball(seq: number, changes: Partial<Ball> = {}): Ball {
  return {
    seq, cycle: 1, innings: 1, over: 1, delivery: seq, legal: true,
    batter: 'Len', bowler: 'Vic', batRuns: 0, extraRuns: 0,
    extraType: null, wicketType: null, playerOut: null, ...changes,
  };
}

test('scores extras, balls faced, bowler figures and a non-striker run-out', () => {
  const { innings: [score] } = computeScorecard([
    ball(1, { legal: false, extraType: 'wide', extraRuns: 2 }),
    ball(2, { legal: false, extraType: 'no-ball', extraRuns: 1, batRuns: 4 }),
    ball(3, { extraType: 'bye', extraRuns: 2 }),
    ball(4, { legal: false, extraType: 'bye', extraRuns: 3 }),
    ball(5, { extraType: 'leg-bye', extraRuns: 1 }),
    ball(6, { extraType: 'penalty', extraRuns: 5 }),
    ball(7, { wicketType: 'caught', playerOut: 'Len' }),
    ball(8, { batter: 'Rey', wicketType: 'run-out', playerOut: 'Kai' }),
  ]);

  expect(score).toMatchObject({ runs: 18, wickets: 2, legalBalls: 5, overs: '0.5', runRate: 21.6 });
  expect(score.extras).toEqual({ total: 14, wide: 2, 'no-ball': 2, bye: 4, 'leg-bye': 1, penalty: 5 });
  expect(score.batters).toEqual([
    { name: 'Len', runs: 4, balls: 6, dismissal: 'caught' },
    { name: 'Rey', runs: 0, balls: 1, dismissal: null },
    { name: 'Kai', runs: 0, balls: 0, dismissal: 'run-out' },
  ]);
  expect(score.bowlers).toEqual([{ name: 'Vic', runs: 8, legalBalls: 5, wickets: 1 }]);
});

test('uses the latest cycle and returns a zero run rate before the first legal ball', () => {
  const scorecard = computeScorecard([
    ball(1, { batRuns: 6 }),
    ball(2, { cycle: 2, legal: false, extraType: 'wide', extraRuns: 1 }),
    ball(3, { cycle: 2, innings: 2, batRuns: 2 }),
  ]);

  expect(scorecard).toMatchObject({
    cycle: 2,
    target: 2,
    innings: [
      { runs: 1, legalBalls: 0, overs: '0.0', runRate: 0 },
      { runs: 2, legalBalls: 1, overs: '0.1', runRate: 12 },
    ],
  });
  expect(computeScorecard([])).toEqual({ cycle: 1, target: null, innings: [] });
});
