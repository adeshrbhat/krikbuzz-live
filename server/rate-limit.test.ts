import { expect, test } from 'vitest';
import { createRateLimiter } from './rate-limit.ts';

test('expires attempts individually and limits clients independently', () => {
  const take = createRateLimiter(2, 10_000);

  expect(take('one', 0)).toBe(0);
  expect(take('one', 4_000)).toBe(0);
  expect(take('one', 5_000)).toBe(5);
  expect(take('two', 5_000)).toBe(0);
  expect(take('one', 10_000)).toBe(0);
  expect(take('one', 10_000)).toBe(4);
  expect(take('one', 14_000)).toBe(0);
});
