import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { BallWithCommentary, BallMessage, BallsResponse, CommentaryMessage } from '../shared/cricket.ts';
import type { ChatEvent, ChatMessage } from '../shared/chat.ts';
import type { LeaderboardMessage, LeaderboardResponse } from '../shared/predictions.ts';
import { parseReplayCursor } from './replay-cursor.ts';

const maxSendBuffer = 2 * 1024 * 1024;
const maxReplayBuffer = 256;

type Viewer = {
  socket: WebSocket;
  matchId: string;
  lastSeq: number | undefined;
  pending: BallMessage[] | null;
  alive: boolean;
};

export function attachBallHub(
  server: Server,
  readBalls: (matchId: string, since: number) => Promise<BallsResponse | null>,
) {
  const sockets = new WebSocketServer({ noServer: true, clientTracking: false, maxPayload: 1024 });
  const viewers = new Set<Viewer>();
  let stopped = false;

  function sendPayload(viewer: Viewer, data: string) {
    if (viewer.socket.readyState !== WebSocket.OPEN) return false;
    if (viewer.socket.bufferedAmount + Buffer.byteLength(data) > maxSendBuffer) {
      viewer.socket.terminate();
      return false;
    }
    viewer.socket.send(data);
    return true;
  }

  function send(viewer: Viewer, message: BallMessage, payload?: string) {
    if (message.seq <= (viewer.lastSeq ?? 0)) return;
    if (sendPayload(viewer, payload ?? JSON.stringify(message))) viewer.lastSeq = message.seq;
  }

  function publishEvent(message: ChatEvent | LeaderboardMessage | CommentaryMessage) {
    if (!viewers.size) return;
    const payload = JSON.stringify(message);
    for (const viewer of viewers) {
      if (viewer.matchId === message.matchId) sendPayload(viewer, payload);
    }
  }

  function deliverLive(viewer: Viewer, message: BallMessage, payload?: string) {
    if (viewer.socket.readyState !== WebSocket.OPEN || message.seq <= (viewer.lastSeq ?? 0)) return;

    if (viewer.pending) {
      if (viewer.pending.length >= maxReplayBuffer) viewer.socket.terminate();
      else viewer.pending.push(message);
    } else if (viewer.lastSeq !== undefined && message.seq > viewer.lastSeq + 1) {
      // A second process or a lost commit acknowledgement can leave a gap in local publish events.
      viewer.pending = [message];
      void replay(viewer, viewer.lastSeq);
    } else {
      send(viewer, message, payload);
    }
  }

  async function replay(viewer: Viewer, since: number) {
    try {
      const result = await readBalls(viewer.matchId, since);
      if (viewer.socket.readyState !== WebSocket.OPEN) return;
      if (!result) {
        viewer.socket.close(1008, 'Match not found');
        return;
      }

      for (const ball of result.balls) {
        send(viewer, { ...ball, type: 'ball', sentAt: Date.now() });
        if (viewer.socket.readyState !== WebSocket.OPEN) return;
      }
      const buffered = viewer.pending ?? [];
      viewer.pending = null;
      for (const message of buffered) deliverLive(viewer, message);
    } catch {
      viewer.socket.close(1011, 'Could not replay balls');
    }
  }

  function subscribe(socket: WebSocket, matchId: string, since: number | undefined) {
    const viewer: Viewer = { socket, matchId, lastSeq: since, pending: since === undefined ? null : [], alive: true };
    viewers.add(viewer);
    socket.on('pong', () => { viewer.alive = true; });
    socket.on('close', () => viewers.delete(viewer));
    socket.on('error', () => socket.terminate());
    if (since !== undefined) void replay(viewer, since);
  }

  function reject(socket: Duplex, status: string) {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  async function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const onError = () => socket.destroy();
    socket.on('error', onError);

    let url: URL;
    try {
      url = new URL(request.url ?? '', 'http://localhost');
    } catch {
      return reject(socket, '400 Bad Request');
    }
    if (url.pathname !== '/ws') return reject(socket, '404 Not Found');

    const ids = url.searchParams.getAll('matchId');
    const cursors = url.searchParams.getAll('since');
    const since = cursors.length ? parseReplayCursor(cursors[0]) : undefined;
    if (ids.length !== 1 || !ids[0] || cursors.length > 1 || since === null) {
      return reject(socket, '400 Bad Request');
    }

    try {
      // Validate the match without loading any history before subscribing.
      if (!(await readBalls(ids[0], Number.MAX_SAFE_INTEGER))) return reject(socket, '404 Not Found');
      if (stopped || socket.destroyed) return socket.destroy();
      sockets.handleUpgrade(request, socket, head, (ws) => {
        socket.off('error', onError);
        subscribe(ws, ids[0], since);
      });
    } catch {
      reject(socket, '503 Service Unavailable');
    }
  }

  server.on('upgrade', upgrade);

  const heartbeat = setInterval(() => {
    for (const viewer of viewers) {
      if (viewer.socket.readyState !== WebSocket.OPEN || !viewer.alive || viewer.socket.bufferedAmount > maxSendBuffer) {
        viewer.socket.terminate();
      } else {
        viewer.alive = false;
        viewer.socket.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();

  return {
    publish(matchId: string, ball: BallWithCommentary) {
      if (!viewers.size) return;
      const message: BallMessage = { ...ball, type: 'ball', sentAt: Date.now() };
      const payload = JSON.stringify(message);
      for (const viewer of viewers) {
        if (viewer.matchId === matchId) deliverLive(viewer, message, payload);
      }
    },
    publishLeaderboard(matchId: string, response: LeaderboardResponse) {
      publishEvent({ type: 'leaderboard', matchId, ...response });
    },
    publishChat(matchId: string, message: ChatMessage) {
      publishEvent({ type: 'chat', matchId, message });
    },
    publishCommentary(matchId: string, seq: number, line: string) {
      publishEvent({ type: 'commentary', matchId, seq, line });
    },
    close() {
      stopped = true;
      clearInterval(heartbeat);
      server.off('upgrade', upgrade);
      for (const { socket } of viewers) socket.terminate();
      sockets.close();
    },
  };
}
