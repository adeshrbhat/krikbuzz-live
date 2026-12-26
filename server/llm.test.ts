import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createLlm } from './llm.ts';
import { isAbusive } from './moderation.ts';

const env = {
  GROQ_API_KEY: 'groq-test', GROQ_MODEL: 'openai/gpt-oss-20b',
  GEMINI_API_KEY: 'gemini-test', GEMINI_MODEL: 'gemini-3.5-flash-lite',
};

test('bypasses the providers for word-list matches and uses Gemini when Groq is rate-limited', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '15' } }))
    .mockImplementation(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"abusive":true}' }] } }] }));
  const llm = createLlm(env, request);
  await expect(isAbusive('Ｋｉｌｌ yourself', llm)).resolves.toBe(true);
  expect(request).not.toHaveBeenCalled();
  await expect(isAbusive('Hostile example for provider moderation', llm)).resolves.toBe(true);
  await expect(isAbusive('Another provider example', llm)).resolves.toBe(true);
  expect(request.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual([
    'api.groq.com', 'generativelanguage.googleapis.com', 'generativelanguage.googleapis.com',
  ]);
  const [url, options] = request.mock.calls[1];
  expect(String(url)).toMatch(/gemini-3\.5-flash-lite:generateContent$/);
  expect(options?.headers).toMatchObject({ 'x-goog-api-key': 'gemini-test' });
  expect(JSON.parse(String(options?.body)).contents).toEqual([{ role: 'user', parts: [{ text: 'Hostile example for provider moderation' }] }]);
});

test('requires a boolean verdict and falls back to the word list on provider failures', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"abusive":"false"}' } }] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(isAbusive('That was a strong over.', createLlm(env, request))).resolves.toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
});

test('keeps Flash-Lite moderation within the free project request limit', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({ candidates: [{ content: { parts: [{ text: '{"abusive":true}' }] } }] }));
  const llm = createLlm({ GEMINI_API_KEY: env.GEMINI_API_KEY, GEMINI_MODEL: env.GEMINI_MODEL }, request);

  for (let i = 0; i < 15; i++) await expect(isAbusive('Provider example', llm)).resolves.toBe(true);
  await expect(isAbusive('Provider example over the limit', llm)).resolves.toBe(false);
  expect(request).toHaveBeenCalledTimes(15);
});

test('aborts stalled requests and gives the backup the rest of one deadline', async () => {
  const signals: AbortSignal[] = [];
  const request = vi.fn<typeof fetch>(async (_url, options) => {
    const signal = options!.signal!;
    signals.push(signal);
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const start = performance.now();
  const verdict = await createLlm(env, request)('JSON only', 'Good play', z.object({ abusive: z.boolean() }), 200);
  expect(verdict).toBeUndefined();
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  expect(performance.now() - start).toBeLessThan(500);
});
