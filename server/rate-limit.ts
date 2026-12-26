export function createRateLimiter(limit: number, windowMs: number) {
  const attempts = new Map<string, number[]>();
  let sweepAt = 0;

  // Return zero for an accepted attempt, otherwise the number of seconds to retry.
  return (key: string, now = Date.now()): number => {
    const expired = now - windowMs;
    if (now >= sweepAt) {
      for (const [id, timestamps] of attempts) {
        if (timestamps[timestamps.length - 1] <= expired) attempts.delete(id);
      }
      sweepAt = now + windowMs;
    }

    const recent = (attempts.get(key) ?? []).filter((time) => time > expired);
    if (recent.length >= limit) return Math.ceil((recent[0] - expired) / 1000);
    attempts.set(key, [...recent, now]);
    return 0;
  };
}
