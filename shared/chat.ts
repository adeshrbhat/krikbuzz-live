export const maxChatLength = 280;
export const chatHistorySize = 50;

export type ChatMessage = { id: number; name: string; text: string; createdAt: string };
export type ChatResponse = { messages: ChatMessage[] };
export type ChatEvent = { type: 'chat'; matchId: string; message: ChatMessage };
