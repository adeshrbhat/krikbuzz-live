import type { z } from 'zod';
import { createRateLimiter } from './rate-limit.ts';

export type Llm = <T>(
  instructions: string, input: string, output: z.ZodType<T>, timeoutMs: number, maxOutputTokens?: number,
) => Promise<T | undefined>;
type Provider = {
  url: string;
  headers: Record<string, string>;
  body: (instructions: string, input: string, maxOutputTokens: number) => object;
  content: (response: Response) => Promise<string | undefined>;
  limited?: () => boolean;
  retryAt: number;
};

export function createLlm(env: NodeJS.ProcessEnv, request = fetch): Llm {
  const groqModel = env.GROQ_MODEL;
  const geminiModel = env.GEMINI_MODEL;
  const groqKey = env.GROQ_API_KEY;
  const geminiKey = env.GEMINI_API_KEY;
  const groqMinute = createRateLimiter(10, 60_000);
  const groqDay = createRateLimiter(100, 86_400_000);
  const geminiMinute = createRateLimiter(15, 60_000);
  const geminiDay = createRateLimiter(500, 86_400_000);
  const providers: Provider[] = [];

  if (groqModel && groqKey) providers.push({
    url: 'https://api.groq.com/openai/v1/chat/completions',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: (instructions, input, maxOutputTokens) => ({
      model: groqModel, max_completion_tokens: maxOutputTokens, temperature: 0,
      ...(maxOutputTokens > 256 && groqModel === 'openai/gpt-oss-20b' ? { reasoning_effort: 'low' } : {}),
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
    }),
    async content(response) {
      const data: { choices?: { message?: { content?: string } }[] } = await response.json();
      return data.choices?.[0]?.message?.content;
    },
    limited: () => groqModel === 'openai/gpt-oss-20b' && (groqMinute('groq') > 0 || groqDay('groq') > 0),
    retryAt: 0,
  });

  if (geminiModel && geminiKey) providers.push({
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
    headers: { 'x-goog-api-key': geminiKey },
    body: (instructions, input, maxOutputTokens) => ({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: input }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens, temperature: 0 },
    }),
    async content(response) {
      const data: { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } = await response.json();
      return data.candidates?.[0]?.content?.parts?.filter(({ thought }) => !thought).map(({ text }) => text).join('');
    },
    limited: () => geminiModel === 'gemini-3.5-flash-lite' && (geminiMinute('gemini') > 0 || geminiDay('gemini') > 0),
    retryAt: 0,
  });

  return async (instructions, input, output, timeoutMs, maxOutputTokens = 256) => {
    const deadline = performance.now() + timeoutMs;
    for (const [index, provider] of providers.entries()) {
      const remaining = Math.ceil(deadline - performance.now());
      if (remaining <= 0) break;
      if (Date.now() < provider.retryAt || provider.limited?.()) continue;
      const attemptMs = index === 0 && providers.length > 1 ? Math.min(remaining, Math.ceil(timeoutMs * 0.6)) : remaining;
      const signal = AbortSignal.timeout(attemptMs);
      try {
        const response = await request(provider.url, {
          method: 'POST', signal, redirect: 'error',
          headers: { 'Content-Type': 'application/json', ...provider.headers },
          body: JSON.stringify(provider.body(instructions, input, maxOutputTokens)),
        });
        if (!response.ok) {
          if (response.status === 429) {
            const seconds = Number(response.headers.get('Retry-After'));
            provider.retryAt = Date.now() + (seconds > 0 ? seconds : 60) * 1_000;
          }
          void response.body?.cancel().catch(() => {});
          continue;
        }

        const content = await provider.content(response);
        if (!content || signal.aborted) continue;
        const parsed = output.safeParse(JSON.parse(content));
        if (parsed.success) {
          if (env.RENDER === 'true') console.info('LLM response accepted from', new URL(provider.url).hostname);
          return parsed.data;
        }
      } catch {
        // Timeout, network errors, and invalid output all leave the next provider available.
      }
    }
  };
}
