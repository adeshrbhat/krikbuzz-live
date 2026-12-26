import { expect, test } from 'vitest';
import type { Ball } from '../shared/cricket.ts';
import { computeScorecard } from '../shared/scorecard.ts';
import { nextDemoBall } from './demo-match.ts';

test('replays the seeded T20 match through all-out, a successful chase, and the next cycle', () => {
  const balls: Ball[] = [];
  let next = nextDemoBall(undefined);
  while (next.cycle === 1 && next.seq <= 300) {
    balls.push(next);
    next = nextDemoBall(next);
  }

  expect(next).toEqual({ ...balls[0], seq: balls.length + 1, cycle: 2 });
  expect(balls).toEqual(balls.map(({ seq, ...ball }, index) => ({ ...ball, seq: index + 1 })));
  expect(balls.some((ball) => ball.extraType === 'wide' && !ball.legal)).toBe(true);
  expect(balls.some((ball) => ball.extraType === 'no-ball' && !ball.legal)).toBe(true);
  expect(computeScorecard(balls)).toMatchObject({
    target: 135,
    innings: [{ runs: 134, wickets: 10, overs: '19.2' }, { runs: 135, wickets: 9, overs: '17.4' }],
  });
  expect(computeScorecard(balls.slice(0, -1)).innings[1].runs).toBeLessThan(135);
});

test('changes ends on completed odd runs and between six-ball overs', () => {
  let ball = nextDemoBall(undefined);
  let legalBallsInOver = 0;
  let freeHit = false;

  for (let i = 0; i < 300 && ball.cycle === 1; i++) {
    const next = nextDemoBall(ball);
    legalBallsInOver += Number(ball.legal);
    if (freeHit) expect([null, 'run-out']).toContain(ball.wicketType);

    if (next.innings !== ball.innings || next.cycle !== ball.cycle) {
      expect(next).toMatchObject({ over: 1, delivery: 1 });
      freeHit = false;
      legalBallsInOver = 0;
      ball = next;
      continue;
    }

    const overEnded = legalBallsInOver === 6;
    expect(next.over).toBe(ball.over + Number(overEnded));
    expect(next.delivery).toBe(overEnded ? 1 : ball.delivery + 1);
    if (!ball.wicketType) {
      const oddRuns = (ball.batRuns + ball.extraRuns - Number(!ball.legal)) % 2 === 1;
      expect(next.batter !== ball.batter).toBe(oddRuns !== overEnded);
    }

    if (overEnded) legalBallsInOver = 0;
    freeHit = ball.extraType === 'no-ball' || (freeHit && !ball.legal);
    ball = next;
  }
});
