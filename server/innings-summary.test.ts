import { expect, test, vi } from 'vitest';
import { demoDeliveries } from './demo-match.ts';
import { createInningsSummary } from './innings-summary.ts';
import { createLlm } from './llm.ts';

const match = { homeTeam: 'Cedar City', awayTeam: 'Harbor Eleven' };
const cycle = demoDeliveries.map((ball, index) => ({ ...ball, seq: index + 1, cycle: 1 }));
const firstInnings = cycle.filter((ball) => ball.innings === 1);

test('summarizes the latest completed innings, including a short chase and a cycle rollover', async () => {
  const summarize = createInningsSummary();
  expect(await summarize({ ...match, balls: firstInnings.slice(0, -1) })).toBeNull();
  const first = await summarize({ ...match, balls: firstInnings });
  expect(first).toMatchObject({ cycle: 1, innings: 1, team: 'Cedar City' });
  expect(first?.highlights).toHaveLength(3);
  expect(first?.highlights[0]).toContain('134/10');
  expect(await summarize({ ...match, balls: cycle.slice(0, -1) })).toEqual(first);

  const chase = await summarize({ ...match, balls: cycle });
  expect(chase).toMatchObject({ cycle: 1, innings: 2, team: 'Harbor Eleven' });
  expect(chase?.highlights[0]).toContain('135/');
  const rollover = [...cycle, { ...cycle[0], seq: cycle.length + 1, cycle: 2 }];
  expect(await summarize({ ...match, balls: rollover })).toEqual(chase);
});

test.each([true, false])('validates the provider set and reuses one request per fixture innings (valid: %s)', async (valid) => {
  let choices: string[][] = [];
  const request = vi.fn<typeof fetch>(async (_url, options) => {
    choices = JSON.parse(JSON.parse(String(options?.body)).messages[1].content);
    const highlights = valid ? choices[1] : ['Cedar City scored 900 runs.', ...choices[0].slice(1)];
    return Response.json({ choices: [{ message: { content: JSON.stringify({ highlights }) } }] });
  });
  const summarize = createInningsSummary(createLlm({ GROQ_API_KEY: 'test', GROQ_MODEL: 'test' }, request));
  const [first, concurrent] = await Promise.all([
    summarize({ ...match, balls: firstInnings }), summarize({ ...match, balls: firstInnings }),
  ]);
  expect(first?.highlights).toEqual(choices[valid ? 1 : 0]);
  expect(concurrent).toEqual(first);
  const secondCycle = firstInnings.map((ball) => ({ ...ball, cycle: 2, seq: ball.seq + cycle.length }));
  expect(await summarize({ ...match, balls: secondCycle })).toEqual({ ...first, cycle: 2 });
  expect(request).toHaveBeenCalledTimes(1);
});
