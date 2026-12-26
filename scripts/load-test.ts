import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import type { BallMessage, MatchesResponse } from '../shared/cricket.ts';

const [, , target, seconds = '30'] = process.argv;
const duration = Number(seconds);
if (!target || !Number.isSafeInteger(duration) || duration < 1) {
  throw new Error('Usage: npm run load:test -- <http(s) or ws(s) URL> [seconds]');
}

const http = new URL(target);
if (http.protocol === 'ws:') http.protocol = 'http:';
if (http.protocol === 'wss:') http.protocol = 'https:';
if (http.protocol !== 'http:' && http.protocol !== 'https:') {
  throw new Error('The target must use http, https, ws or wss.');
}

const endpoint = new URL('/ws?matchId=demo', http);
endpoint.protocol = http.protocol === 'https:' ? 'wss:' : 'ws:';

async function lastSeq() {
  const response = await fetch(new URL('/api/matches', http), {
    cache: 'no-store',
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`Match API returned HTTP ${response.status}.`);
  const { matches }: MatchesResponse = await response.json();
  const demo = matches.find(({ id }) => id === 'demo');
  if (!demo || demo.status !== 'live' || !Number.isSafeInteger(demo.lastSeq)) {
    throw new Error('The target did not return a live demo with a valid sequence.');
  }
  return demo.lastSeq;
}

type Receipt = { seq: number; latency: number };
type Client = { socket: WebSocket; receipts: Receipt[] };
const clients: Client[] = [];
let invalidMessages = 0;

try {
  await lastSeq();
  const connections: Promise<unknown>[] = [];
  for (let index = 0; index < 50; index++) {
    const socket = new WebSocket(endpoint, { handshakeTimeout: 15_000 });
    const receipts: Receipt[] = [];
    clients.push({ socket, receipts });
    socket.on('error', () => {});
    socket.on('message', (data) => {
      const receivedAt = Date.now();
      try {
        const message: BallMessage | null = JSON.parse(data.toString());
        if (message?.type !== 'ball') return;
        if (!Number.isSafeInteger(message.seq) || !Number.isFinite(message.sentAt)) {
          invalidMessages++;
          return;
        }
        receipts.push({ seq: message.seq, latency: receivedAt - message.sentAt });
      } catch {
        invalidMessages++;
      }
    });
    connections.push(once(socket, 'open'));
  }
  await Promise.all(connections);

  const startSeq = await lastSeq();
  await delay(duration * 1000);
  const endSeq = await lastSeq();
  await delay(1_200); // Count late arrivals separately from missed balls.

  const expected = endSeq - startSeq;
  let received = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  const latencies: number[] = [];
  for (const { receipts } of clients) {
    const seen = new Set<number>();
    let last = startSeq;
    for (const { seq, latency } of receipts) {
      if (seq <= startSeq || seq > endSeq) continue;
      if (seq < last) outOfOrder++;
      last = seq;
      if (seen.has(seq)) {
        duplicates++;
      } else {
        seen.add(seq);
        latencies.push(latency);
      }
    }
    received += seen.size;
  }

  latencies.sort((a, b) => a - b);
  const percentile = (p: number) => latencies[Math.ceil(p * latencies.length) - 1] ?? null;
  const missed = expected * clients.length - received;
  const late = latencies.filter((latency) => latency > 1000).length;
  const disconnected = clients.filter(({ socket }) => socket.readyState !== WebSocket.OPEN).length;
  console.log(JSON.stringify({
    clients: clients.length, durationSeconds: duration, startSeq, endSeq,
    expectedPerClient: expected, received, missed, duplicates, outOfOrder, late,
    disconnected, invalidMessages,
    deliveryMs: { min: latencies[0] ?? null, p50: percentile(0.5), p95: percentile(0.95), max: latencies.at(-1) ?? null },
  }, null, 2));
  if (expected < 1 || missed || duplicates || outOfOrder || late || disconnected || invalidMessages) {
    process.exitCode = 1;
  }
} finally {
  for (const { socket } of clients) socket.terminate();
}
