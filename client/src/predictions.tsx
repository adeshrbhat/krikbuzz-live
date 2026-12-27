import { useState } from 'react';
import type { AuthResponse } from '../../shared/auth.ts';
import { predictionBuckets } from '../../shared/predictions.ts';
import type { LeaderboardResponse, PredictionBucket, PredictionTarget } from '../../shared/predictions.ts';

type PickResult = { target: PredictionTarget } & (
  { kind: 'saved'; bucket: PredictionBucket } | { kind: 'error'; message: string; locked: boolean }
);

export function PredictionChoices({ target, token, connected, sessionExpired }: {
  target: PredictionTarget;
  token: AuthResponse['token'];
  connected: boolean;
  sessionExpired: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PickResult>();
  const current = result?.target.cycle === target.cycle && result.target.innings === target.innings &&
    result.target.over === target.over ? result : undefined;
  const blocked = !connected || pending || current?.kind === 'saved' || (current?.kind === 'error' && current.locked);

  async function submit(bucket: PredictionBucket) {
    if (blocked) return;
    setPending(true);
    setResult(undefined);
    try {
      const response = await fetch('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ innings: target.innings, over: target.over, bucket }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) sessionExpired();
        setResult({ target, kind: 'error', locked: response.status === 409, message: data.error ?? 'Could not save your prediction.' });
        return;
      }
      setResult({ target, kind: 'saved', bucket });
    } catch {
      setResult({ target, kind: 'error', locked: false, message: 'Could not save your prediction. Try again.' });
    } finally {
      setPending(false);
    }
  }

  return (
    <fieldset className="mt-4 grid gap-2">
      <legend className="sr-only">Runs in the over</legend>
      <div className="grid grid-cols-3 gap-2">
        {predictionBuckets.map((bucket) => (
          <button key={bucket} type="button" aria-disabled={blocked}
            aria-pressed={current?.kind === 'saved' && current.bucket === bucket} onClick={() => void submit(bucket)}
            className="action px-2 aria-pressed:border-lime-300 aria-pressed:text-lime-300">
            {bucket} runs
          </button>
        ))}
      </div>
      <p role="status" className="text-sm text-lime-300">
        {pending ? 'Saving prediction…' : result?.kind === 'saved'
          ? `Saved ${result.bucket} runs for innings ${result.target.innings}, over ${result.target.over}.` : ''}
      </p>
      {result?.kind === 'error' && <p role="alert" className="text-sm text-amber-200">{result.message}</p>}
    </fieldset>
  );
}

export function Leaderboard({ data, error }: { data?: LeaderboardResponse; error?: boolean }) {
  return (
    <section id="leaderboard-panel" tabIndex={-1} aria-labelledby="leaderboard" className="match-panel">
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
