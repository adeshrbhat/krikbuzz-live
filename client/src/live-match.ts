import { useEffect, useState } from 'react';
import type { Ball, BallMessage, BallsResponse, MatchesResponse } from '../../shared/cricket.ts';
import type { LeaderboardMessage, LeaderboardResponse } from '../../shared/predictions.ts';

type Snapshot = { match: MatchesResponse['matches'][number]; balls: Ball[] };
type Connection = 'Connecting' | 'Live' | 'Reconnecting';
type LeaderboardState = { data?: LeaderboardResponse; error?: boolean };

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Could not load the demo score.');
  return response.json();
}

export function useLiveMatch() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [connection, setConnection] = useState<Connection>('Connecting');
  const [leaderboard, setLeaderboard] = useState<LeaderboardState>({});

  useEffect(() => {
    const controller = new AbortController();
    let current: Snapshot | undefined;
    let lastSeq = 0;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;

    function retryWith(work: () => unknown) {
      if (controller.signal.aborted) return;
      setConnection('Reconnecting');
      const cap = Math.min(15_000, 500 * 2 ** attempt++);
      retry = setTimeout(work, cap * (0.5 + Math.random() / 2));
    }

    function connect() {
      if (controller.signal.aborted) return;
      const url = new URL('/ws', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('matchId', 'demo');
      url.searchParams.set('since', String(lastSeq));
      const stream = new WebSocket(url);
      socket = stream;
      let reloadSnapshot = false;
      let receivedLeaderboard = false;

      async function loadLeaderboard() {
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
          const data = await readJson<LeaderboardResponse>('/api/matches/demo/leaderboard', signal);
          if (!signal.aborted && socket === stream && !receivedLeaderboard) setLeaderboard({ data });
        } catch {
          if (!controller.signal.aborted && socket === stream && !receivedLeaderboard) {
            setLeaderboard((previous) => ({ ...previous, error: true }));
          }
        }
      }

      stream.onopen = () => {
        if (controller.signal.aborted) return;
        setConnection('Live');
        void loadLeaderboard();
      };
      stream.onmessage = (event) => {
        if (controller.signal.aborted || reloadSnapshot || !current || typeof event.data !== 'string') return;

        let message: BallMessage | LeaderboardMessage | null;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message?.type === 'leaderboard' && message.matchId === 'demo' && Array.isArray(message.leaderboard)) {
          receivedLeaderboard = true;
          setLeaderboard({ data: { leaderboard: message.leaderboard } });
          return;
        }
        if (message?.type !== 'ball' || !Number.isSafeInteger(message.seq) || message.seq <= lastSeq) return;
        if (message.seq !== lastSeq + 1) {
          reloadSnapshot = true;
          stream.close();
          return;
        }

        const { type: _type, sentAt: _sentAt, ...ball } = message;
        const previous = current.balls.at(-1);
        const balls = previous?.cycle === ball.cycle ? [...current.balls, ball] : [ball];
        current = { ...current, balls };
        lastSeq = ball.seq;
        attempt = 0;
        setSnapshot(current);
      };
      stream.onclose = () => retryWith(reloadSnapshot ? loadSnapshot : connect);
    }

    async function loadSnapshot() {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
        const { matches } = await readJson<MatchesResponse>('/api/matches', signal);
        const match = matches.find(({ id }) => id === 'demo');
        if (!match) throw new Error('The demo match is missing.');
        const { balls } = await readJson<BallsResponse>(
          `/api/matches/demo/balls?since=${match.cycleStartSeq - 1}`, signal,
        );
        if (controller.signal.aborted) return;

        const latest = balls.at(-1);
        current = { match, balls: balls.filter((ball) => ball.cycle === latest?.cycle) };
        lastSeq = latest?.seq ?? 0;
        setSnapshot(current);
        connect();
      } catch {
        retryWith(loadSnapshot);
      }
    }

    void loadSnapshot();
    return () => {
      controller.abort();
      clearTimeout(retry);
      socket?.close();
    };
  }, []);

  return { snapshot, connection, leaderboard };
}
