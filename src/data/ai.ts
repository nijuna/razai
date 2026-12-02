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

/** Stream a chat completion through `/api/ai/chat`. Resolves with the full text. */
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
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (block.startsWith('event: error')) errored = true;
      const data = block.split('\n').find((l) => l.startsWith('data: '))?.slice(6);
      if (!data || data === '[DONE]') continue;
      try {
        const j = JSON.parse(data) as { text?: unknown };
        if (typeof j.text === 'string') {
          full += j.text;
          opts.onText(j.text);
        }
      } catch {
        /* ignore malformed event */
      }
    }
  }
  return errored && !full ? fail('AI_PROVIDER_ERROR') : { ok: true, value: full };
}
