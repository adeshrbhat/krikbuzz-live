import type { Pool } from 'pg';
import { z } from 'zod';
import { commentaryChoices, templateCommentary } from '../shared/commentary.ts';
import type { Ball } from '../shared/cricket.ts';
import { demoDeliveries } from './demo-match.ts';
import type { Llm } from './llm.ts';

type Position = Pick<Ball, 'innings' | 'over' | 'delivery'>;
type CommentaryRow = Position & { line: string };

function key({ innings, over, delivery }: Position) {
  return `${innings}/${over}/${delivery}`;
}

const fixture = demoDeliveries.map(({ innings, over, delivery, ...ball }) => {
  const position = { innings, over, delivery };
  return { ...position, choices: commentaryChoices({ ...position, ...ball }) };
});
const choices = new Map(fixture.map((ball) => [key(ball), ball.choices]));
const batchSize = 20;

export async function generateCommentary(batch: typeof fixture, llm: Llm): Promise<CommentaryRow[]> {
  const validLine = (line: string, index: number) => batch[index]?.choices.includes(line) ?? false;
  const output = z.object({ lines: z.array(z.string()).length(batch.length) })
    .refine(({ lines }) => lines.some(validLine));
  const result = await llm(
    'Write one cricket commentary line per delivery. Copy one of the two verified phrasings for each delivery, in order. Use the result-first phrasing when it reads better. Reply with JSON only, as {"lines":["line", ...]}.',
    JSON.stringify(batch.map((ball) => ball.choices)), output, 15_000, 1_500,
  );
  return result?.lines.flatMap((line, index) => {
    const { innings, over, delivery } = batch[index];
    return validLine(line, index) ? [{ innings, over, delivery, line }] : [];
  }) ?? [];
}

export function createCommentary(pool: Pool, llm?: Llm) {
  const cached = new Map<string, string>();
  const played = new Map<string, number>();
  let cycle = 0;

  function remember(ball: Ball) {
    if (cycle !== ball.cycle) {
      cycle = ball.cycle;
      played.clear();
    }
    played.set(key(ball), ball.seq);
  }

  function lineFor(ball: Ball) {
    const line = cached.get(key(ball));
    return line && commentaryChoices(ball).includes(line) ? line : templateCommentary(ball);
  }

  function start(onLine?: (seq: number, line: string) => void) {
    let stopped = false;
    let offset = 0;
    let timer = setTimeout(run, 0);
    timer.unref();

    async function refresh() {
      const { rows } = await pool.query<CommentaryRow>(`
        SELECT innings, over_number AS "over", delivery, line
        FROM krikbuzz.commentary_cache WHERE match_id = 'demo'
      `);
      for (const row of rows) {
        const position = key(row);
        if (cached.has(position) || !choices.get(position)?.includes(row.line)) continue;
        cached.set(position, row.line);
        const seq = played.get(position);
        if (seq !== undefined) onLine?.(seq, row.line);
      }
    }

    async function run() {
      try {
        await refresh();
        if (stopped || !llm || cached.size === fixture.length) return;
        const batch = [...fixture.slice(offset), ...fixture.slice(0, offset)]
          .filter((ball) => !cached.has(key(ball))).slice(0, batchSize);
        offset = fixture.indexOf(batch[batch.length - 1]) + 1;
        const lines = await generateCommentary(batch, llm);
        if (stopped || !lines.length) return;
        await pool.query(`
          INSERT INTO krikbuzz.commentary_cache (match_id, innings, over_number, delivery, line)
          SELECT 'demo', item.innings, item."over", item.delivery, item.line
          FROM jsonb_to_recordset($1::jsonb) AS item(innings int, "over" int, delivery int, line text)
          ON CONFLICT DO NOTHING
        `, [JSON.stringify(lines)]);
        if (!stopped) await refresh();
      } catch (error) {
        const code = error instanceof Error && 'code' in error ? error.code : undefined;
        console.error('Could not refresh demo commentary.', code ?? '');
      } finally {
        if (!stopped && llm && cached.size < fixture.length) {
          timer = setTimeout(run, 60_000);
          timer.unref();
        }
      }
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  return { lineFor, remember, start };
}
