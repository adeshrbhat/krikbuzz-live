import type { Pool } from 'pg';
import { chatHistorySize } from '../shared/chat.ts';
import type { ChatMessage } from '../shared/chat.ts';
import type { User } from '../shared/auth.ts';

type ChatRow = Omit<ChatMessage, 'createdAt'> & { createdAt: Date };

export async function listChat(pool: Pool, matchId: string) {
  const { rows } = await pool.query<ChatRow>(`
    SELECT c.id, u.name, c.text, c.created_at AS "createdAt"
    FROM krikbuzz.chat_messages AS c JOIN krikbuzz.users AS u ON u.id = c.user_id
    WHERE c.match_id = $1 ORDER BY c.id DESC LIMIT $2
  `, [matchId, chatHistorySize]);
  return { messages: rows.reverse().map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) };
}

export async function saveChat(pool: Pool, matchId: string, user: User, text: string) {
  const { rows: [message] } = await pool.query<Omit<ChatRow, 'name'>>(`
    INSERT INTO krikbuzz.chat_messages (match_id, user_id, text) VALUES ($1, $2, $3)
    RETURNING id, text, created_at AS "createdAt"
  `, [matchId, user.id, text]);
  return { ...message, name: user.name, createdAt: message.createdAt.toISOString() };
}
