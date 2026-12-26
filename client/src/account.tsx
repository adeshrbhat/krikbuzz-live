import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AuthResponse } from '../../shared/auth.ts';

const inputStyle = 'w-full rounded-lg border border-emerald-700 bg-black/20 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300';
const buttonStyle = 'rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300 disabled:opacity-60';

export function Account({ session, setSession }: {
  session: AuthResponse | undefined;
  setSession: (session: AuthResponse | undefined) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError('');

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? 'Could not sign in.');
        return;
      }
      setSession(data);
    } catch {
      setError('Sign-in is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  async function advanceBall() {
    if (!session) return;
    setPending(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) setSession(undefined);
        setError(data.error ?? 'Could not advance the match.');
        return;
      }
      setNotice('One ball added.');
    } catch {
      setError('The simulator is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="rounded-xl border border-emerald-800 bg-emerald-950/60">
      <summary className="cursor-pointer rounded-xl px-4 py-3 font-semibold focus-visible:outline-2 focus-visible:outline-lime-300">
        {session ? `Signed in as ${session.user.name}` : 'Log in or sign up'}
      </summary>
      <div className="grid gap-3 px-4 pb-4">
        {session ? (
          <div className="flex flex-wrap gap-3">
            {session.user.role === 'admin' && (
              <button type="button" className={buttonStyle} disabled={pending} onClick={advanceBall}>
                {pending ? 'Advancing…' : 'Advance one ball'}
              </button>
            )}
            <button type="button" className={buttonStyle} disabled={pending} onClick={() => {
              setSession(undefined);
              setMode('login');
              setError('');
              setNotice('');
            }}>
              Log out
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <fieldset disabled={pending} className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={mode === 'login'} className={`${buttonStyle} aria-pressed:bg-emerald-800`} onClick={() => {
                  setMode('login');
                  setError('');
                }}>
                  Log in
                </button>
                <button type="button" aria-pressed={mode === 'signup'} className={`${buttonStyle} aria-pressed:bg-emerald-800`} onClick={() => {
                  setMode('signup');
                  setError('');
                }}>
                  Sign up
                </button>
              </div>
              {mode === 'signup' && (
                <label className="grid gap-1 text-sm text-emerald-100">
                  Name
                  <input name="name" autoComplete="name" required maxLength={80} className={inputStyle} />
                </label>
              )}
              <label className="grid gap-1 text-sm text-emerald-100">
                Email
                <input name="email" type="email" autoComplete="username" required maxLength={254} className={inputStyle} />
              </label>
              <label className="grid gap-1 text-sm text-emerald-100">
                Password
                <input
                  name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required minLength={8} className={inputStyle}
                />
              </label>
              <button type="submit" className={`${buttonStyle} w-fit bg-lime-300 text-emerald-950`}>
                {pending ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}
              </button>
            </fieldset>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        {notice && <p role="status" className="text-sm text-emerald-100">{notice}</p>}
      </div>
    </details>
  );
}
