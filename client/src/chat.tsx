import { useState } from 'react';
import type { FormEvent } from 'react';
import { maxChatLength } from '../../shared/chat.ts';
import type { ChatMessage } from '../../shared/chat.ts';

export function Chat({ messages, error, session, receive, openAccount, sessionExpired }: {
  messages?: ChatMessage[];
  error?: boolean;
  session?: string;
  receive: (message: ChatMessage) => void;
  openAccount: () => void;
  sessionExpired: (token: string) => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !text.trim() || sending) return;
    setSending(true);
    setSendError('');
    try {
      const response = await fetch('/api/matches/demo/chat', {
        method: 'POST', headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401) sessionExpired(session);
        setSendError(data.error ?? 'Could not send your message.');
        return;
      }
      receive(data.message);
      setText('');
    } catch {
      setSendError('Could not send your message. Try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section id="chat-panel" tabIndex={-1} aria-labelledby="match-chat" className="match-panel">
      <h2 id="match-chat" className="text-lg font-semibold">Match chat</h2>
      {error && <p role="alert" className="mt-2 text-sm text-amber-200">Could not load recent messages.</p>}
      {!messages && !error && <p role="status" className="mt-2 text-sm text-emerald-100">Loading chat…</p>}
      {messages?.length === 0 && <p role="status" className="mt-2 text-sm text-emerald-100">No messages yet.</p>}
      <div aria-label="Recent chat messages" role="log" tabIndex={messages?.length ? 0 : undefined}
        className="mt-2 max-h-64 overflow-y-auto rounded-sm">
        <ol className="divide-y divide-emerald-800">
          {messages?.slice().reverse().map((message) => (
            <li key={message.id} className="wrap-anywhere py-2 text-sm">
              <span className="font-semibold text-lime-300">{message.name}</span>{' '}
              <span className="text-emerald-50">{message.text}</span>
            </li>
          ))}
        </ol>
      </div>
      {session ? (
        <form onSubmit={send} className="mt-3 grid gap-2">
          <label htmlFor="chat-text" className="text-sm font-medium">Message</label>
          <div className="flex gap-2">
            <input id="chat-text" value={text} required maxLength={maxChatLength} readOnly={sending}
              onChange={(event) => setText(event.target.value)} aria-describedby="chat-note"
              className="match-input flex-1" />
            <button type="submit" aria-disabled={sending || !text.trim()} className="action">
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
          <p id="chat-note" className="text-xs text-emerald-100">Messages are public and may be checked by an AI moderation service.</p>
          {sendError && <p role="alert" className="text-sm text-amber-200">{sendError}</p>}
        </form>
      ) : <button type="button" onClick={openAccount} className="sign-in-link">Log in or sign up to chat</button>}
    </section>
  );
}
