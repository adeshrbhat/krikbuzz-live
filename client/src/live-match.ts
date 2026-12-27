import { useEffect, useState } from 'react';
import type { BallWithCommentary, BallMessage, BallsResponse, CommentaryMessage, MatchesResponse } from '../../shared/cricket.ts';
import { chatHistorySize } from '../../shared/chat.ts';
import type { ChatEvent, ChatMessage, ChatResponse } from '../../shared/chat.ts';
import type { LeaderboardMessage, LeaderboardResponse } from '../../shared/predictions.ts';

type Snapshot = { match: MatchesResponse['matches'][number]; balls: BallWithCommentary[] };
type Connection = 'Connecting' | 'Live' | 'Reconnecting';
type LeaderboardState = { data?: LeaderboardResponse; error?: boolean };
type ChatState = { messages?: ChatMessage[]; error?: boolean };

function mergeChat(previous: ChatMessage[] = [], incoming: ChatMessage[]) {
  const messages = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) => a.id - b.id).slice(-chatHistorySize);
}

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Could not load the demo score.');
  return response.json();
}

export function useLiveMatch() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [connection, setConnection] = useState<Connection>('Connecting');
  const [leaderboard, setLeaderboard] = useState<LeaderboardState>({});
  const [chat, setChat] = useState<ChatState>({});

  function receiveChat(message: ChatMessage) {
    setChat((previous) => ({ ...previous, messages: mergeChat(previous.messages, [message]) }));
  }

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

      async function loadChat() {
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
          const { messages } = await readJson<ChatResponse>('/api/matches/demo/chat', signal);
          if (!signal.aborted && socket === stream) {
            setChat((previous) => ({ messages: mergeChat(previous.messages, messages) }));
          }
        } catch {
          if (!controller.signal.aborted && socket === stream) setChat((previous) => ({ ...previous, error: true }));
        }
      }

      stream.onopen = () => {
        if (controller.signal.aborted) return;
        setConnection('Live');
        void loadLeaderboard();
        void loadChat();
      };
      stream.onmessage = (event) => {
        if (controller.signal.aborted || reloadSnapshot || !current || typeof event.data !== 'string') return;

        let message: BallMessage | LeaderboardMessage | ChatEvent | CommentaryMessage | null;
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
        if (message?.type === 'chat' && message.matchId === 'demo' && Number.isSafeInteger(message.message?.id)) {
          receiveChat(message.message);
          return;
        }
        if (message?.type === 'commentary' && message.matchId === 'demo' && typeof message.line === 'string') {
          const { seq, line } = message;
          const index = current.balls.findIndex((ball) => ball.seq === seq);
          if (index < 0 || current.balls[index].commentary === line) return;
          const balls = [...current.balls];
          balls[index] = { ...balls[index], commentary: line };
          current = { ...current, balls };
          setSnapshot(current);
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

  return { snapshot, connection, leaderboard, chat, receiveChat };
}
