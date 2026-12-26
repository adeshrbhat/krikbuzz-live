import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AuthResponse } from '../../shared/auth.ts';
import type { Ball } from '../../shared/cricket.ts';
import { nextPredictionTarget } from '../../shared/predictions.ts';
import { computeScorecard } from '../../shared/scorecard.ts';
import { Account } from './account.tsx';
import { Chat } from './chat.tsx';
import { useLiveMatch } from './live-match.ts';
import { Leaderboard, PredictionChoices } from './predictions.tsx';
import './styles.css';

function describeBall(ball: Ball) {
  const details: string[] = [];
  if (ball.wicketType) details.push(`${ball.playerOut} out (${ball.wicketType.replace('-', ' ')})`);
  if (ball.batRuns) details.push(`${ball.batRuns} ${ball.batRuns === 1 ? 'run' : 'runs'}`);
  if (ball.extraType) details.push(`${ball.extraRuns} ${ball.extraType.replace('-', ' ')}`);
  return details.join(' · ') || 'Dot ball';
}

function App() {
  const [session, setSession] = useState<AuthResponse>();
  const { snapshot, connection, leaderboard, chat, receiveChat } = useLiveMatch();
  const scorecard = snapshot && computeScorecard(snapshot.balls);
  const latest = snapshot?.balls.at(-1);
  const target = scorecard && nextPredictionTarget(latest, scorecard);
  const feed = snapshot?.balls.slice(-10).reverse() ?? [];

  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl content-start gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Krikbuzz Live</h1>
        <p role="status" className="flex items-center gap-2 rounded-full border border-emerald-700 px-3 py-1.5 text-sm text-emerald-100">
          <span aria-hidden="true" className={`size-2 rounded-full ${connection === 'Live' ? 'bg-lime-300' : 'bg-amber-300'}`} />
          {connection}
        </p>
      </header>

      <section aria-label="Demo scorecard" aria-live="polite" className="rounded-2xl border border-emerald-800 bg-emerald-950/60 p-4 sm:p-6">
        {snapshot && scorecard ? (
          <>
            <h2 className="text-xl font-semibold text-white sm:text-2xl">
              {snapshot.match.homeTeam} vs {snapshot.match.awayTeam}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {scorecard.innings.map((score) => (
                <div key={score.innings} className="rounded-xl bg-black/20 p-3 sm:p-4">
                  <p className="text-sm font-medium text-emerald-100">
                    {score.innings === 1 ? snapshot.match.homeTeam : snapshot.match.awayTeam}
                  </p>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <strong className="text-4xl font-bold tabular-nums">{score.runs}/{score.wickets}</strong>
                    <span className="text-sm text-emerald-100">{score.overs} overs</span>
                  </p>
                </div>
              ))}
            </div>
            {scorecard.target !== null && <p className="mt-3 text-sm text-emerald-100">Target {scorecard.target}</p>}
            {!scorecard.innings.length && <p className="text-emerald-100">Waiting for the first ball.</p>}
          </>
        ) : (
          <p className="text-emerald-100">
            {connection === 'Reconnecting' ? 'Scores are temporarily unavailable. Retrying…' : 'Loading score…'}
          </p>
        )}
      </section>

      <Account session={session} setSession={setSession} />

      <div className="grid gap-4 sm:grid-cols-2">
        <section aria-labelledby="prediction-heading" className="min-w-0 rounded-xl border border-emerald-800 bg-emerald-950/60 p-4">
          <h2 id="prediction-heading" className="text-lg font-semibold">Predict the next over</h2>
          {!target && <p className="mt-2 text-sm text-emerald-100">Waiting for the match…</p>}
          {target && (
            <>
              <p className="mt-2 text-sm text-emerald-100">
                Cycle {target.cycle} · Innings {target.innings} · Over {target.over}
              </p>
              <p className="mt-1 text-sm text-emerald-100">
                {connection !== 'Live' ? 'Waiting for the live connection.' : latest
                  ? `Innings ${latest.innings}, over ${latest.over} is locked. Picks close at the first delivery.`
                  : 'Picks lock at the first delivery.'}
              </p>
              {session ? (
                <PredictionChoices key={`${session.user.id}:${target.cycle}:${target.innings}:${target.over}`}
                  target={target} token={session.token} connected={connection === 'Live'}
                  sessionExpired={() => setSession((current) => current === session ? undefined : current)} />
              ) : <p className="mt-3 text-sm font-medium text-lime-300">Log in or sign up to make a pick.</p>}
            </>
          )}
        </section>
        <Leaderboard {...leaderboard} />
      </div>

      <Chat key={session?.user.id} {...chat} session={session?.token} receive={receiveChat}
        sessionExpired={(token) => setSession((current) => current?.token === token ? undefined : current)} />

      {snapshot && (
        <section aria-labelledby="latest-deliveries">
          <h2 id="latest-deliveries" className="mb-3 text-lg font-semibold">Latest deliveries</h2>
          {feed.length ? (
            <ol className="divide-y divide-emerald-800 overflow-hidden rounded-xl border border-emerald-800">
              {feed.map((ball) => (
                <li key={ball.seq} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_2fr] sm:gap-3">
                  <p className="text-xs tabular-nums text-emerald-100">
                    Innings {ball.innings} · Over {ball.over}, ball {ball.delivery}
                  </p>
                  <p className="text-sm font-medium">{describeBall(ball)}</p>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-emerald-100">Deliveries will appear here as the match starts.</p>}
        </section>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
