import { useState } from 'react';
import type { FormEvent } from 'react';
import { maxQuestionLength } from '../../shared/ask.ts';

export function AskMatch({ token, openAccount, sessionExpired }: {
  token?: string; openAccount: () => void; sessionExpired: (token: string) => void;
}) {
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
    <section id="ask-panel" tabIndex={-1} aria-labelledby="ask-match" className="match-panel">
      <h2 id="ask-match" className="text-lg font-semibold">Ask the Match</h2>
      {token ? (
        <form onSubmit={ask} className="mt-3 grid gap-2">
          <label htmlFor="match-question" className="text-sm font-medium">Question</label>
          <div className="flex gap-2">
            <input id="match-question" name="question" required maxLength={maxQuestionLength} readOnly={pending}
              placeholder="Who is the top scorer?" className="match-input flex-1" />
            <button type="submit" aria-disabled={pending} className="action">
              Ask
            </button>
          </div>
          <p role="status" className="wrap-anywhere text-sm text-emerald-50">{pending ? 'Reading the match…' : answer}</p>
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        </form>
      ) : <button type="button" onClick={openAccount} className="sign-in-link">Log in or sign up to ask a question</button>}
    </section>
  );
}
