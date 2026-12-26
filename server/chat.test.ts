import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import WebSocket from 'ws';
import { maxChatLength } from '../shared/chat.ts';
import type { ChatEvent } from '../shared/chat.ts';
import { createApp } from './app.ts';
import { createLlm } from './llm.ts';
import { attachBallHub } from './websocket.ts';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!testDatabaseUrl)('persists and publishes approved chat while rejecting invalid, abusive and rate-limited posts', async () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const modelBlocked = 'Your kind does not belong here.';
  const classify = vi.fn<typeof fetch>(async (_url, init) => {
    const { messages } = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ abusive: messages[1].content === modelBlocked }) } }] });
  });
  const server = createServer(createApp(pool, {
    jwtSecret: 'disposable-chat-test', advance: async () => [], enqueue: (work) => work(),
    llm: createLlm({ GROQ_API_KEY: 'test-key', GROQ_MODEL: 'test-model' }, classify),
    publishChat: (matchId, message) => hub.publishChat(matchId, message),
  }));
  const hub = attachBallHub(server, async (matchId) => matchId === 'demo' ? { balls: [] } : null);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws?matchId=demo&since=0`);
  const published: ChatEvent[] = [];
  socket.on('message', (data) => published.push(JSON.parse(data.toString())));
  try {
    await once(socket, 'open');
    const api = request(server);
    const path = '/api/matches/demo/chat';
    expect((await api.get(path).expect(200)).body).toEqual({ messages: [] });
    await api.get('/api/matches/unknown/chat').expect(404);
    await api.post(path).send({ text: 'Great over' }).expect(401);
    const { body: fan } = await api.post('/api/auth/signup').send({
      email: 'chat-fan@example.com', name: 'Chat Fan', password: 'test-password-only',
    }).expect(201);
    const post = (text: string) => api.post(path).set('Authorization', `Bearer ${fan.token}`).send({ text });
    await api.post('/api/matches/unknown/chat').set('Authorization', `Bearer ${fan.token}`).send({ text: 'Great over' }).expect(404);
    await post('   ').expect(400);
    await post('x'.repeat(maxChatLength + 1)).expect(400);
    await post('Two\nlines').expect(400);
    await post('Go die').expect(422);
    expect(classify).not.toHaveBeenCalled();
    await post(modelBlocked).expect(422);
    expect(classify).toHaveBeenCalledTimes(1);

    const literalText = '<em>Great over</em>';
    const { body: { message } } = await post(`  ${literalText} `).expect('Content-Type', /application\/json/).expect(201);
    expect(message).toEqual({ id: expect.any(Number), name: 'Chat Fan', text: literalText, createdAt: expect.any(String) });
    await vi.waitFor(() => expect(published).toEqual([{ type: 'chat', matchId: 'demo', message }]));
    expect((await api.get(path).expect(200)).body).toEqual({ messages: [message] });

    const burst = await Promise.all(['Fine shot', 'Good fielding', 'Great bowling'].map((text) => post(text)));
    expect(burst.map(({ status }) => status).sort()).toEqual([201, 201, 429]);
    expect(Number(burst.find(({ status }) => status === 429)?.headers['retry-after'])).toBeGreaterThan(0);
    const { body: other } = await api.post('/api/auth/signup').send({
      email: 'other-chat-fan@example.com', name: 'Another Fan', password: 'test-password-only',
    }).expect(201);
    await api.post(path).set('Authorization', `Bearer ${other.token}`).send({ text: 'Nice match' }).expect(201);
    await vi.waitFor(() => expect(published).toHaveLength(4));
    const { body: history } = await api.get(path).expect(200);
    expect(history.messages).toEqual(published.map((event) => event.message).sort((a, b) => a.id - b.id));
  } finally {
    hub.close();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  }
}, 15_000);
