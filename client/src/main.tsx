import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { BallsResponse, MatchesResponse, Scorecard } from '../../shared/cricket.ts';
import { computeScorecard } from '../../shared/scorecard.ts';
import './styles.css';

type Snapshot = { match: MatchesResponse['matches'][number]; scorecard: Scorecard };

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error('Could not load the demo score.');
  return response.json();
}

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadScore() {
      const { matches } = await readJson<MatchesResponse>('/api/matches', controller.signal);
      const match = matches.find(({ id }) => id === 'demo');
      if (!match) throw new Error('The demo match is missing.');

      const { balls } = await readJson<BallsResponse>(
        `/api/matches/demo/balls?since=${match.cycleStartSeq - 1}`, controller.signal,
      );
      if (!controller.signal.aborted) setSnapshot({ match, scorecard: computeScorecard(balls) });
    }

    void loadScore().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [refresh]);

  return (
    <main className="mx-auto grid min-h-dvh max-w-4xl content-center gap-6 px-6 py-16">
      <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">Krikbuzz Live</h1>
      <section aria-label="Demo scorecard" aria-live="polite" className="grid gap-3 text-emerald-100">
        {snapshot ? (
          <>
            <h2 className="text-xl font-semibold">{snapshot.match.homeTeam} vs {snapshot.match.awayTeam}</h2>
            {snapshot.scorecard.innings.map((score) => (
              <p key={score.innings}>
                {score.innings === 1 ? snapshot.match.homeTeam : snapshot.match.awayTeam}{' '}
                <strong>{score.runs}/{score.wickets}</strong> ({score.overs} overs)
              </p>
            ))}
            {snapshot.scorecard.target && <p>Target {snapshot.scorecard.target}</p>}
            {!snapshot.scorecard.innings.length && <p>Waiting for the first ball.</p>}
          </>
        ) : (
          <p>{failed ? 'Scores are temporarily unavailable.' : 'Loading score…'}</p>
        )}
      </section>
      <button
        type="button"
        className="w-fit rounded-lg border border-emerald-300 px-4 py-2 text-sm font-semibold
          text-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-300
          disabled:opacity-60"
        disabled={!snapshot && !failed}
        onClick={() => {
          setSnapshot(undefined);
          setFailed(false);
          setRefresh((value) => value + 1);
        }}
      >
        Refresh score
      </button>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
