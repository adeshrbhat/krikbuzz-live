import { useEffect, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import type { AuthResponse } from '../../shared/auth.ts';

export function Account({ panelRef, session, setSession }: {
  panelRef: RefObject<HTMLDetailsElement | null>;
  session: AuthResponse | undefined;
  setSession: (session: AuthResponse | undefined) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const summary = useRef<HTMLElement>(null);
  const priorSession = useRef(session);

  useEffect(() => {
    if (priorSession.current !== session) summary.current?.focus();
    priorSession.current = session;
  }, [session]);

  function selectMode(next: 'login' | 'signup') {
    if (pending) return;
    setMode(next);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError('');

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(fields)),
        signal: AbortSignal.timeout(15_000),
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
    if (!session || pending) return;
    setPending(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(15_000),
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
    <details ref={panelRef} className="match-panel p-0">
      <summary ref={summary} className="wrap-anywhere cursor-pointer rounded-xl px-4 py-3 font-semibold">
        {session ? `Signed in as ${session.user.name}` : 'Log in or sign up'}
      </summary>
      <div className="grid gap-3 px-4 pb-4">
        {session ? (
          <div className="flex flex-wrap gap-3">
            {session.user.role === 'admin' && (
              <button type="button" className="action" aria-disabled={pending} onClick={advanceBall}>
                {pending ? 'Advancing…' : 'Advance one ball'}
              </button>
            )}
            <button type="button" className="action" aria-disabled={pending} onClick={() => {
              if (pending) return;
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
            <fieldset className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={mode === 'login'} aria-disabled={pending}
                  className="action aria-pressed:bg-emerald-800" onClick={() => selectMode('login')}>
                  Log in
                </button>
                <button type="button" aria-pressed={mode === 'signup'} aria-disabled={pending}
                  className="action aria-pressed:bg-emerald-800" onClick={() => selectMode('signup')}>
                  Sign up
                </button>
              </div>
              {mode === 'signup' && (
                <label className="grid gap-1 text-sm text-emerald-100">
                  Name
                  <input name="name" autoComplete="name" required readOnly={pending} maxLength={80} className="match-input w-full" />
                </label>
              )}
              <label className="grid gap-1 text-sm text-emerald-100">
                Email
                <input name="email" type="email" autoComplete="username" required readOnly={pending} maxLength={254} className="match-input w-full" />
              </label>
              <label className="grid gap-1 text-sm text-emerald-100">
                Password
                <input
                  name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required readOnly={pending} minLength={8} className="match-input w-full"
                />
              </label>
              <button type="submit" aria-disabled={pending} className="action w-fit border-lime-300 bg-lime-300 text-emerald-950">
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
