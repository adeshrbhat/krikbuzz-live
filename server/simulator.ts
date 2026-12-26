import type { Pool } from 'pg';
import type { Ball } from '../shared/cricket.ts';
import { appendDemoBall } from './matches.ts';

export function createSimulator(pool: Pool, onBall?: (ball: Ball) => void) {
  let queue: Promise<unknown> = Promise.resolve();

  function advance(count = 1) {
    const run = queue.then(async () => {
      const balls: Ball[] = [];
      for (let i = 0; i < count; i++) {
        const ball = await appendDemoBall(pool);
        balls.push(ball);
        onBall?.(ball);
      }
      return balls;
    });
    queue = run.catch(() => {});
    return run;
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

  return { advance, start };
}
