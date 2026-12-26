import { useState } from 'react';
import type { AuthResponse } from '../../shared/auth.ts';
import { predictionBuckets } from '../../shared/predictions.ts';
import type { LeaderboardResponse, PredictionBucket, PredictionTarget } from '../../shared/predictions.ts';

export function PredictionChoices({ target, token, connected, sessionExpired }: {
  target: PredictionTarget;
  token: AuthResponse['token'];
  connected: boolean;
  sessionExpired: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [picked, setPicked] = useState<PredictionBucket>();
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');

  async function submit(bucket: PredictionBucket) {
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ innings: target.innings, over: target.over, bucket }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) sessionExpired();
        if (response.status === 409) setUnavailable(true);
        setError(data.error ?? 'Could not save your prediction.');
        return;
      }
      setPicked(bucket);
    } catch {
      setError('Could not save your prediction. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <fieldset disabled={!connected || pending || Boolean(picked) || unavailable} className="mt-4 grid gap-2">
      <legend className="sr-only">Runs in the over</legend>
      <div className="grid grid-cols-3 gap-2">
        {predictionBuckets.map((bucket) => (
          <button key={bucket} type="button" aria-pressed={picked === bucket} onClick={() => void submit(bucket)}
            className="rounded-lg border border-emerald-700 px-2 py-2.5 text-sm font-semibold aria-pressed:border-lime-300 aria-pressed:text-lime-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300 disabled:opacity-70">
            {bucket} runs
          </button>
        ))}
      </div>
      {pending && <p role="status" className="text-sm text-emerald-100">Saving prediction…</p>}
      {picked && <p role="status" className="text-sm text-lime-300">Prediction saved for {picked} runs.</p>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    </fieldset>
  );
}

export function Leaderboard({ data, error }: { data?: LeaderboardResponse; error?: boolean }) {
  return (
    <section aria-labelledby="leaderboard" className="min-w-0 rounded-xl border border-emerald-800 bg-emerald-950/60 p-4">
      <h2 id="leaderboard" className="text-lg font-semibold">Leaderboard</h2>
      <div aria-live="polite" className="mt-2">
        {error && <p className="text-sm text-amber-200">Could not refresh the leaderboard.</p>}
        {!data && !error && <p className="text-sm text-emerald-100">Loading leaderboard…</p>}
        {data && (data.leaderboard.length ? (
          <ol className="divide-y divide-emerald-800">
            {data.leaderboard.map(({ userId, name, points }) => (
              <li key={userId} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 wrap-anywhere font-medium">{name}</span>
                <span className="shrink-0 tabular-nums text-lime-300">{points} pts</span>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-emerald-100">No predictions scored yet.</p>)}
      </div>
    </section>
  );
}
