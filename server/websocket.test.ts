import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { Ball, BallMessage, BallsResponse, CommentaryMessage } from '../shared/cricket.ts';
import { commentaryChoices } from '../shared/commentary.ts';
import type { LeaderboardMessage } from '../shared/predictions.ts';
import { nextDemoBall } from './demo-match.ts';
import { attachBallHub } from './websocket.ts';

const fixture: Ball[] = [];
for (let i = 0; i < 7; i++) fixture.push(nextDemoBall(fixture.at(-1)));

async function startHub(readBalls: Parameters<typeof attachBallHub>[1]) {
  const server = createServer();
  const hub = attachBallHub(server, readBalls);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;

  function connect<Message = BallMessage>(path: string, autoPong = true) {
    const socket = new WebSocket(url + path, { autoPong });
    const received: Message[] = [];
    socket.on('message', (data) => received.push(JSON.parse(data.toString())));
    socket.on('error', () => {});
    return { socket, received };
  }

  async function close() {
    hub.close();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }

  return { connect, close, publish: hub.publish, publishLeaderboard: hub.publishLeaderboard, publishCommentary: hub.publishCommentary };
}

test('sends commentary in replay and publishes updates without moving the ball cursor', async () => {
  const [initial, rephrased] = commentaryChoices(fixture[0]);
  const replayed = { ...fixture[0], commentary: initial };
  const hub = await startHub(async (id, since) => ({ balls: id === 'demo' && since === 0 ? [replayed] : [] }));
  try {
    const demo = hub.connect<BallMessage | LeaderboardMessage | CommentaryMessage>('/ws?matchId=demo&since=0');
    const other = hub.connect('/ws?matchId=another');
    await Promise.all([once(demo.socket, 'open'), once(other.socket, 'open')]);
    const response = { leaderboard: [{ userId: 'fan-id', name: 'Fan', points: 10 }] };
    await vi.waitFor(() => expect(demo.received).toHaveLength(1));
    hub.publishLeaderboard('demo', response);
    hub.publishCommentary('demo', replayed.seq, rephrased);
    hub.publish('demo', fixture[1]);
    await vi.waitFor(() => expect(demo.received).toEqual([
      { ...replayed, type: 'ball', sentAt: expect.any(Number) },
      { type: 'leaderboard', matchId: 'demo', ...response },
      { type: 'commentary', matchId: 'demo', seq: replayed.seq, line: rephrased },
      { ...fixture[1], type: 'ball', sentAt: expect.any(Number) },
    ]));
    expect(other.received).toEqual([]);
  } finally {
    await hub.close();
  }
});

test('reconnect replays missed balls once, even when deliveries arrive during replay', async () => {
  const committed = [fixture[0]];
  let beginReplay!: () => void;
  let finishReplay!: () => void;
  const replayStarted = new Promise<void>((resolve) => { beginReplay = resolve; });
  const release = new Promise<void>((resolve) => { finishReplay = resolve; });

  const hub = await startHub(async (id, since) => {
    if (id !== 'demo') return null;
    const balls = committed.filter((ball) => ball.seq > since);
    if (since === 2) {
      beginReplay();
      await release;
    }
    return { balls };
  });

  try {
    const first = hub.connect('/ws?matchId=demo');
    await once(first.socket, 'open');
    committed.push(fixture[1]);
    hub.publish('demo', fixture[1]);
    await vi.waitFor(() => expect(first.received.map(({ seq }) => seq)).toEqual([2]));
    const disconnected = once(first.socket, 'close');
    first.socket.close();
    await disconnected;

    committed.push(fixture[2]);
    const next = hub.connect('/ws?matchId=demo&since=2');
    await replayStarted;
    hub.publish('demo', fixture[2]); // The same ball is already in the replay snapshot.
    committed.push(fixture[3]);
    hub.publish('demo', fixture[3]);
    finishReplay();

    await vi.waitFor(() => expect(next.received.map(({ seq }) => seq)).toEqual([3, 4]));
    committed.push(fixture[4]);
    hub.publish('demo', fixture[4]);
    await vi.waitFor(() => expect(next.received.map(({ seq }) => seq)).toEqual([3, 4, 5]));
    expect(next.received).toEqual(fixture.slice(2, 5).map((ball) => ({
      ...ball, type: 'ball', sentAt: expect.any(Number),
    })));

    committed.push(fixture[5], fixture[6]);
    hub.publish('demo', fixture[6]); // Another instance wrote the previous delivery.
    await vi.waitFor(() => expect(next.received.map(({ seq }) => seq)).toEqual([3, 4, 5, 6, 7]));
  } finally {
    finishReplay();
    await hub.close();
  }
});

test('rejects invalid socket paths, matches and cursors before upgrading', async () => {
  const hub = await startHub(async (id) => id === 'demo' ? { balls: [] } : null);
  try {
    for (const [path, status] of [
      ['/unknown?matchId=demo', 404],
      ['/ws?matchId=unknown', 404],
      ['/ws', 400],
      ['/ws?matchId=demo&since=-1', 400],
      ['/ws?matchId=demo&since=1&since=2', 400],
    ] as const) {
      const { socket } = hub.connect(path);
      const [, response] = await once(socket, 'unexpected-response');
      response.resume();
      socket.terminate();
      expect(response.statusCode).toBe(status);
    }
  } finally {
    await hub.close();
  }
});

test('pings every 30 seconds and drops a client that never answers', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const hub = await startHub(async () => ({ balls: [] }));

  try {
    const { socket } = hub.connect('/ws?matchId=demo', false);
    await once(socket, 'open');
    const ping = once(socket, 'ping');
    const close = once(socket, 'close');
    vi.advanceTimersByTime(30_000);
    await ping;
    vi.advanceTimersByTime(30_000);
    await close;
    expect(socket.readyState).toBe(WebSocket.CLOSED);
  } finally {
    await hub.close();
    vi.useRealTimers();
  }
});
