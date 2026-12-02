/**
 * Request shapes and stream parsers for the BYOK providers (design §8.1).
 * Hosts are fixed; the user's key is forwarded in memory only.
 */
import type { AiProvider } from '../../shared/api.js';

export interface ChatInput {
  provider: AiProvider;
  model: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  maxTokens: number;
}

export interface UpstreamRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  /** Text delta from one parsed SSE `data:` JSON payload. Throws on a provider error event. */
  extract: (json: unknown) => string | undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

export function upstreamFor(input: ChatInput, key: string): UpstreamRequest {
  const system = input.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const dialogue = input.messages.filter((m) => m.role !== 'system');
  switch (input.provider) {
    case 'openai':
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: { model: input.model, messages: input.messages, stream: true, max_tokens: input.maxTokens },
        extract: (j) => {
          const x = j as J;
          if (x?.error) throw new Error('provider error');
          const t = x?.choices?.[0]?.delta?.content;
          return typeof t === 'string' ? t : undefined;
        },
      };
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: { model: input.model, max_tokens: input.maxTokens, stream: true, ...(system ? { system } : {}), messages: dialogue },
        extract: (j) => {
          const x = j as J;
          if (x?.type === 'error') throw new Error('provider error');
          return x?.type === 'content_block_delta' && x.delta?.type === 'text_delta' && typeof x.delta.text === 'string' ? x.delta.text : undefined;
        },
      };
    case 'gemini':
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:streamGenerateContent?alt=sse`,
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: {
          contents: dialogue.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          generationConfig: { maxOutputTokens: input.maxTokens },
        },
        extract: (j) => {
          const x = j as J;
          if (x?.error) throw new Error('provider error');
          const parts = x?.candidates?.[0]?.content?.parts;
          if (!Array.isArray(parts)) return undefined;
          const t = parts.map((p: J) => (typeof p?.text === 'string' ? p.text : '')).join('');
          return t || undefined;
        },
      };
  }
}

/** Incremental SSE parser: feed chunks, get `data:` payloads. */
export function sseParser(onData: (data: string) => void): (chunk: string) => void {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    let i: number;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trimStart());
    }
  };
}
