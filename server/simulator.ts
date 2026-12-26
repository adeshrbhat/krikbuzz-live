import type { Pool } from 'pg';
import type { Ball } from '../shared/cricket.ts';
import type { LeaderboardResponse } from '../shared/predictions.ts';
import { appendDemoBall } from './matches.ts';

export function createSimulator(pool: Pool, onBall?: (ball: Ball, leaderboard?: LeaderboardResponse) => void) {
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(work: () => Promise<T>) {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  }

  function advance(count = 1) {
    return enqueue(async () => {
      const balls: Ball[] = [];
      for (let i = 0; i < count; i++) {
        const { ball, leaderboard } = await appendDemoBall(pool);
        balls.push(ball);
        onBall?.(ball, leaderboard);
      }
      return balls;
    });
  }

  function start() {
    let stopped = false;
    let timer = setTimeout(tick, 2_500);

    async function tick() {
      const started = performance.now();
      try {
        await advance();
      } catch (error) {
        const code = error instanceof Error && 'code' in error ? error.code : undefined;
        console.error('Could not save demo ball. Retrying at the next tick.', code ?? '');
      } finally {
        if (!stopped) timer = setTimeout(tick, Math.max(0, 2_500 - (performance.now() - started)));
      }
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  return { advance, enqueue, start };
}
