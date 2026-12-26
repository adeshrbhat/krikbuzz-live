import { useState } from 'react';
import type { FormEvent } from 'react';
import { maxChatLength } from '../../shared/chat.ts';
import type { ChatMessage } from '../../shared/chat.ts';

export function Chat({ messages, error, session, receive, sessionExpired }: {
  messages?: ChatMessage[];
  error?: boolean;
  session?: string;
  receive: (message: ChatMessage) => void;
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
    <section aria-labelledby="match-chat" className="min-w-0 rounded-xl border border-emerald-800 bg-emerald-950/60 p-4">
      <h2 id="match-chat" className="text-lg font-semibold">Match chat</h2>
      {error && <p className="mt-2 text-sm text-amber-200">Could not load recent messages.</p>}
      {!messages && !error && <p className="mt-2 text-sm text-emerald-100">Loading chat…</p>}
      {messages?.length === 0 && <p className="mt-2 text-sm text-emerald-100">No messages yet.</p>}
      <div aria-label="Recent chat messages" role="log" className="mt-2 max-h-64 overflow-y-auto">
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
              className="min-w-0 flex-1 rounded-lg border border-emerald-700 bg-black/20 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300" />
            <button type="submit" disabled={sending || !text.trim()}
              className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300 disabled:opacity-60">
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
          <p id="chat-note" className="text-xs text-emerald-100">Messages are public and may be checked by an AI moderation service.</p>
          {sendError && <p role="alert" className="text-sm text-amber-200">{sendError}</p>}
        </form>
      ) : <p className="mt-3 text-sm font-medium text-lime-300">Log in or sign up to chat.</p>}
    </section>
  );
}
