export function parseReplayCursor(value: unknown): number | null {
  const cursor = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(cursor) ? cursor : null;
}
