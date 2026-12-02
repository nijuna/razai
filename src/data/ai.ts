/**
 * BYOK AI adapter (design §8.1). Keys live only in the `secrets` store, one per
 * provider, and travel to the stateless proxy in `X-User-Key`.
 */
import type { AiProviderId } from '@core/types';
import type { ChatMessage } from '@core/ai';
import { DEFAULT_MODELS, ERROR_MESSAGES, ErrorEnvelopeSchema, type ApiError } from '@shared/api';
import type { RazaiDB } from './db';
import { apiBase, SERVER_UNREACHABLE_MESSAGE, type Result } from './api';
import { defaultSettings } from './settings';

export interface ActiveAi {
  provider: AiProviderId;
  model: string;
  key: string;
}

/** The configured provider with a stored key, or null for zero-key mode. */
export async function activeAi(db: RazaiDB): Promise<ActiveAi | null> {
  const settings = (await db.settings.get('settings')) ?? defaultSettings();
  const provider = settings.aiProvider;
  if (!provider) return null;
  const secret = await db.secrets.get(provider);
  if (!secret?.key) return null;
  return { provider, model: settings.aiModel?.trim() || DEFAULT_MODELS[provider], key: secret.key };
}

export interface StreamOptions {
  signal?: AbortSignal;
  onText: (delta: string) => void;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

export const STREAM_INTERRUPTED_MESSAGE = 'The AI response was interrupted before it finished. Try again.';
export const STREAM_ABORTED_MESSAGE = 'The request was cancelled.';

/**
 * Stream a chat completion through `/api/ai/chat`. Resolves with the full text
 * only when the stream completes cleanly; a dropped connection or a provider
 * error event resolves to an error, never to partial text. Never throws.
 */
export async function streamChat(ai: ActiveAi, messages: ChatMessage[], opts: StreamOptions): Promise<Result<string>> {
  const f = opts.fetchImpl ?? globalThis.fetch;
  const fail = (code: ApiError['code'], message?: string): Result<string> => ({ ok: false, error: { code, message: message ?? ERROR_MESSAGES[code], retryable: true } });
  let res: Response;
  try {
    res = await f(`${apiBase()}/api/ai/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-key': ai.key },
      body: JSON.stringify({ provider: ai.provider, model: ai.model, messages, maxTokens: opts.maxTokens ?? 1024 }),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch {
    if (opts.signal?.aborted) return fail('FETCH_FAILED', STREAM_ABORTED_MESSAGE);
    return fail('FETCH_FAILED', SERVER_UNREACHABLE_MESSAGE);
  }
  if (!res.ok || !res.body) {
    try {
      const env = ErrorEnvelopeSchema.safeParse(await res.json());
      if (env.success) return { ok: false, error: env.data.error };
    } catch {
      /* fall through */
    }
    return fail('AI_PROVIDER_ERROR');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  let errored = false;
  const handle = (block: string) => {
    if (block.startsWith('event: error')) {
      errored = true;
      return;
    }
    const data = block.split('\n').find((l) => l.startsWith('data: '))?.slice(6);
    if (!data || data === '[DONE]') return;
    try {
      const j = JSON.parse(data) as { text?: unknown };
      if (typeof j.text === 'string') {
        full += j.text;
        opts.onText(j.text);
      }
    } catch {
      /* ignore malformed event */
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        handle(buf.slice(0, i));
        buf = buf.slice(i + 2);
      }
    }
    if (buf.trim()) handle(buf);
  } catch {
    // The connection dropped mid-stream (network loss, server crash, or abort).
    if (opts.signal?.aborted) return fail('FETCH_FAILED', STREAM_ABORTED_MESSAGE);
    return fail('AI_PROVIDER_ERROR', STREAM_INTERRUPTED_MESSAGE);
  } finally {
    reader.releaseLock?.();
  }
  // A provider error event means the text is incomplete, even if some arrived.
  if (errored) return fail('AI_PROVIDER_ERROR', full ? STREAM_INTERRUPTED_MESSAGE : undefined);
  return { ok: true, value: full };
}
