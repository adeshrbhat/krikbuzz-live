import { useState } from 'react';
import type { FormEvent } from 'react';
import { maxQuestionLength } from '../../shared/ask.ts';

export function AskMatch({ token, sessionExpired }: { token?: string; sessionExpired: (token: string) => void }) {
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || pending) return;
    const question = String(new FormData(event.currentTarget).get('question') ?? '').trim();
    if (!question) return;
    setError('');
    setAnswer('');
    setPending(true);
    try {
      const response = await fetch('/api/matches/demo/ask', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }), signal: AbortSignal.timeout(10_000),
      });
      const data = await response.json();
      if (response.ok) setAnswer(data.answer);
      else {
        if (response.status === 401) sessionExpired(token);
        setError(data.error ?? 'Could not answer that question.');
      }
    } catch {
      setError('Could not reach the match service. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="ask-match" className="min-w-0 rounded-xl border border-emerald-800 bg-emerald-950/60 p-4">
      <h2 id="ask-match" className="text-lg font-semibold">Ask the Match</h2>
      {token ? (
        <form onSubmit={ask} className="mt-3 grid gap-2">
          <label htmlFor="match-question" className="text-sm font-medium">Question</label>
          <div className="flex gap-2">
            <input id="match-question" name="question" required maxLength={maxQuestionLength} readOnly={pending}
              placeholder="Who is the top scorer?" className="min-w-0 flex-1 rounded-lg border border-emerald-700 bg-black/20 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300" />
            <button type="submit" disabled={pending} className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300 disabled:opacity-60">
              Ask
            </button>
          </div>
          <p role="status" className="wrap-anywhere text-sm text-emerald-50">{pending ? 'Reading the match…' : answer}</p>
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        </form>
      ) : <p className="mt-2 text-sm font-medium text-lime-300">Log in or sign up to ask a question.</p>}
    </section>
  );
}
