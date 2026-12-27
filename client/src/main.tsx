import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AuthResponse } from '../../shared/auth.ts';
import { templateCommentary } from '../../shared/commentary.ts';
import { inningsComplete } from '../../shared/innings-summary.ts';
import { nextPredictionTarget } from '../../shared/predictions.ts';
import { computeScorecard } from '../../shared/scorecard.ts';
import { Account } from './account.tsx';
import { AskMatch } from './ask.tsx';
import { Chat } from './chat.tsx';
import { InningsHighlights } from './innings-summary.tsx';
import { useLiveMatch } from './live-match.ts';
import { Leaderboard, PredictionChoices } from './predictions.tsx';
import './styles.css';

const sectionLinks = [
  ['scorecard', 'Score'], ['deliveries', 'Deliveries'], ['predictions', 'Predict'],
  ['leaderboard-panel', 'Leaderboard'], ['chat-panel', 'Chat'], ['ask-panel', 'Ask'],
];

function App() {
  const [session, setSession] = useState<AuthResponse>();
  const accountPanel = useRef<HTMLDetailsElement>(null);
  const { snapshot, connection, leaderboard, chat, receiveChat } = useLiveMatch();
  const scorecard = snapshot && computeScorecard(snapshot.balls);
  const activeInnings = scorecard?.innings.at(-1);
  const summaryKey = connection === 'Live' && scorecard
    ? `${scorecard.cycle}:${activeInnings?.innings ?? 0}:${activeInnings ? inningsComplete(activeInnings, scorecard.target) : false}`
    : undefined;
  const latest = snapshot?.balls.at(-1);
  const target = scorecard && nextPredictionTarget(latest, scorecard);
  const feed = snapshot?.balls.slice(-10).reverse() ?? [];
  const scoreAnnouncement = snapshot && scorecard?.innings.map((score) => {
    const team = score.innings === 1 ? snapshot.match.homeTeam : snapshot.match.awayTeam;
    return `${team}, ${score.runs} runs for ${score.wickets} wickets, ${Math.floor(score.legalBalls / 6)} overs and ${score.legalBalls % 6} balls.`;
  }).join(' ');

  function openAccount() {
    const panel = accountPanel.current;
    if (!panel) return;
    panel.open = true;
    panel.querySelector('input')?.focus();
  }

  function expireSession(token: string) {
    setSession((current) => current?.token === token ? undefined : current);
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-4xl content-start gap-5 px-4 py-6 sm:px-6 sm:py-10">
      <a href="#scorecard" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:rounded-lg focus:bg-emerald-950 focus:px-3 focus:py-2">
        Skip to match score
      </a>
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Krikbuzz Live</h1>
          <p role="status" aria-label="Connection" className="flex items-center gap-2 rounded-full border border-emerald-700 px-3 py-1.5 text-sm text-emerald-100">
            <span aria-hidden="true" className={`size-2 rounded-full ${connection === 'Live' ? 'bg-lime-300' : 'bg-amber-300'}`} />
            {connection}
          </p>
        </div>
        <nav aria-label="Match sections" className="grid grid-cols-3 gap-x-3 border-b border-emerald-800 pb-1 text-sm font-medium text-emerald-100 sm:flex sm:flex-wrap sm:gap-x-5">
          {sectionLinks.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center rounded-sm underline-offset-4 hover:text-lime-300 hover:underline">{label}</a>
          ))}
        </nav>
      </header>

      <section id="scorecard" tabIndex={-1} aria-label="Demo scorecard" className="match-panel border-t-2 border-t-lime-300 p-4 sm:p-6">
        <p aria-live="polite" aria-atomic="true" className="sr-only">{scoreAnnouncement}</p>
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

      <Account panelRef={accountPanel} session={session} setSession={setSession} />
      <InningsHighlights refreshKey={summaryKey} />

      <section id="deliveries" tabIndex={-1} aria-labelledby="latest-deliveries" className="match-panel">
        <h2 id="latest-deliveries" className="text-lg font-semibold">Latest deliveries</h2>
        {feed.length ? (
          <ol className="mt-2 divide-y divide-emerald-800">
            {feed.map((ball) => (
              <li key={ball.seq} className="grid gap-1 py-2.5 sm:grid-cols-[1fr_2fr] sm:gap-3">
                <p className="text-xs tabular-nums text-emerald-100">
                  Innings {ball.innings} · Over {ball.over}, ball {ball.delivery}
                </p>
                <p className="wrap-anywhere text-sm font-medium">{ball.commentary ?? templateCommentary(ball)}</p>
              </li>
            ))}
          </ol>
        ) : <p className="mt-2 text-sm text-emerald-100">{snapshot ? 'Deliveries will appear here as the match starts.' : 'Waiting for the match feed…'}</p>}
      </section>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <section id="predictions" tabIndex={-1} aria-labelledby="prediction-heading" className="match-panel">
          <h2 id="prediction-heading" className="text-lg font-semibold">Predict the next over</h2>
          {!target && <p className="mt-2 text-sm text-emerald-100">Waiting for the match…</p>}
          {target && (
            <>
              <p className="mt-2 text-sm text-emerald-100">
                Cycle {target.cycle} · Innings {target.innings} · Over {target.over}
              </p>
              <p className="mt-1 text-sm text-emerald-100">
                {connection !== 'Live' ? 'Waiting for the live connection.' : latest
                  ? `Innings ${latest.innings}, over ${latest.over} is locked.`
                  : 'Picks lock at the first delivery.'}
              </p>
              {session ? (
                <PredictionChoices key={session.user.id}
                  target={target} token={session.token} connected={connection === 'Live'}
                  sessionExpired={() => expireSession(session.token)} />
              ) : <button type="button" onClick={openAccount} className="sign-in-link">Log in or sign up to make a pick</button>}
            </>
          )}
        </section>
        <Leaderboard {...leaderboard} />
      </div>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Chat key={`chat:${session?.user.id ?? ''}`} {...chat} session={session?.token} receive={receiveChat}
          openAccount={openAccount} sessionExpired={expireSession} />
        <AskMatch key={`ask:${session?.user.id ?? ''}`} token={session?.token}
          openAccount={openAccount} sessionExpired={expireSession} />
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
