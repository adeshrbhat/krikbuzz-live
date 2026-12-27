import { fileURLToPath } from 'node:url';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { maxQuestionLength } from '../shared/ask.ts';
import type { AskResponse } from '../shared/ask.ts';
import type { Ball, BallsResponse } from '../shared/cricket.ts';
import { maxChatLength } from '../shared/chat.ts';
import type { ChatMessage } from '../shared/chat.ts';
import type { HealthResponse } from '../shared/health.ts';
import type { InningsSummaryResponse } from '../shared/innings-summary.ts';
import { predictionBuckets } from '../shared/predictions.ts';
import { createAuth } from './auth.ts';
import { answerQuestion } from './ask.ts';
import { listChat, saveChat } from './chat.ts';
import { createInningsSummary } from './innings-summary.ts';
import type { Llm } from './llm.ts';
import { listBalls, listMatches, readMatchSnapshot, submitDemoPrediction } from './matches.ts';
import { isAbusive } from './moderation.ts';
import { listLeaderboard } from './predictions.ts';
import { createRateLimiter } from './rate-limit.ts';
import { parseReplayCursor } from './replay-cursor.ts';

type AppOptions = {
  jwtSecret: string;
  advance: (count: number) => Promise<Ball[]>;
  enqueue: <T>(work: () => Promise<T>) => Promise<T>;
  llm?: Llm;
  commentaryFor?: (ball: Ball) => string;
  publishChat?: (matchId: string, message: ChatMessage) => void;
  behindRenderProxy?: boolean;
};

const simulateBody = z.object({ count: z.int().min(1).max(30).default(1) });
const askBody = z.object({ question: z.string().trim().min(1).max(maxQuestionLength) });
const chatBody = z.object({
  text: z.string().trim().min(1).max(maxChatLength).refine((text) => !/[\x00-\x1f\x7f]/u.test(text)),
});
const predictionBody = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.int().min(1).max(20),
  bucket: z.enum(predictionBuckets),
});

export function createApp(pool: Pool, options: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (options.behindRenderProxy) app.set('trust proxy', 1);
  const auth = createAuth(pool, options.jwtSecret);
  const limitChat = createRateLimiter(5, 10_000);
  const summarize = createInningsSummary(options.llm);

  app.get('/api/health', (_request, response) => {
    response.set('X-Server-Time', String(Date.now()));
    response.json({ status: 'ok' } satisfies HealthResponse);
  });

  app.get('/api/matches', async (_request, response) => {
    response.json(await listMatches(pool));
  });

  app.get('/api/matches/:id/innings-summary', async (request, response) => {
    const match = request.params.id === 'demo' ? await readMatchSnapshot(pool, request.params.id, 1) : undefined;
    if (!match) {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json({ summary: await summarize(match) } satisfies InningsSummaryResponse);
  });

  app.get('/api/matches/:id/balls', async (request, response) => {
    const since = request.query.since === undefined ? 0 : parseReplayCursor(request.query.since);
    if (since === null) {
      response.status(400).json({ error: 'since must be a nonnegative integer' });
      return;
    }

    const result = await listBalls(pool, request.params.id, since, options.commentaryFor);
    if (!result) {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json(result);
  });

  app.use('/api/auth', auth.router);
  app.post('/api/matches/:id/ask', auth.authenticate, express.json({ limit: '4kb' }), async (request, response) => {
    const input = askBody.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: `Enter a question of 1 to ${maxQuestionLength} characters.` });
      return;
    }
    const matchId = request.params.id;
    const match = typeof matchId === 'string' ? await readMatchSnapshot(pool, matchId) : undefined;
    if (!match) {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json({ answer: await answerQuestion(input.data.question, match, options.llm) } satisfies AskResponse);
  });

  app.get('/api/matches/:id/chat', async (request, response) => {
    if (request.params.id !== 'demo') {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json(await listChat(pool, request.params.id));
  });

  app.post('/api/matches/:id/chat', auth.authenticate, express.json({ limit: '4kb' }),
    async (request, response) => {
      const matchId = request.params.id;
      if (matchId !== 'demo') {
        response.status(404).json({ error: 'Match not found' });
        return;
      }
      const input = chatBody.safeParse(request.body);
      if (!input.success) {
        response.status(400).json({ error: `Enter a single line of 1 to ${maxChatLength} characters.` });
        return;
      }
      const user = response.locals.user;
      const retryAfter = limitChat(user.id);
      if (retryAfter) {
        response.set('Retry-After', String(retryAfter)).status(429).json({ error: 'Too many messages. Try again shortly.' });
        return;
      }
      const { text } = input.data;
      if (await isAbusive(text, options.llm)) {
        response.status(422).json({ error: 'That message violates the chat rules.' });
        return;
      }
      const message = await saveChat(pool, matchId, user, text);
      options.publishChat?.(matchId, message);
      response.status(201).json({ message });
    });

  app.get('/api/matches/:id/leaderboard', async (request, response) => {
    const result = await listLeaderboard(pool, request.params.id);
    if (!result) {
      response.status(404).json({ error: 'Match not found' });
      return;
    }
    response.json(result);
  });

  app.post('/api/matches/:id/predictions', auth.authenticate, express.json({ limit: '1kb' }),
    async (request, response) => {
      if (request.params.id !== 'demo') {
        response.status(404).json({ error: 'Match not found' });
        return;
      }
      const input = predictionBody.safeParse(request.body);
      if (!input.success) {
        response.status(400).json({ error: 'Enter a valid innings, over and runs bucket.' });
        return;
      }
      const result = await options.enqueue(() => submitDemoPrediction(pool, response.locals.user.id, input.data));
      response.status(result.status).json(result.body);
    });

  app.post('/api/matches/:id/simulate', auth.authenticate, auth.requireAdmin, express.json({ limit: '1kb' }),
    async (request, response) => {
      if (request.params.id !== 'demo') {
        response.status(404).json({ error: 'Match not found' });
        return;
      }
      const hasBody = Boolean(request.get('Transfer-Encoding')) || Number(request.get('Content-Length')) > 0;
      const input = simulateBody.safeParse(hasBody ? request.body : {});
      if (!input.success) {
        response.status(400).json({ error: 'count must be an integer from 1 to 30' });
        return;
      }
      response.json({ balls: await options.advance(input.data.count) } satisfies BallsResponse);
    });

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });
  const apiError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof URIError) {
      response.status(400).json({ error: 'Invalid URL' });
      return;
    }
    if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
      response.status(error.status).json({ error: 'Invalid or oversized JSON body.' });
      return;
    }
    console.error('Could not complete API request.', error?.code ?? '');
    response.status(503).json({ error: 'The service is temporarily unavailable' });
  };
  app.use('/api', apiError);
  app.use(express.static(fileURLToPath(new URL('../dist/client/', import.meta.url))));
  return app;
}
