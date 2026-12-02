/**
 * Typed client for the stateless server (design §7.1, §13). Never throws for
 * HTTP or network failures: every call returns `Result<T>`.
 */
import type { z } from 'zod';
import {
  ERROR_MESSAGES,
  ErrorEnvelopeSchema,
  HealthResponseSchema,
  MediaSearchResponseSchema,
  PdfIntakeResponseSchema,
  WebIntakeResponseSchema,
  YoutubeResponseSchema,
  type ApiError,
  type ApiErrorCode,
  type HealthResponse,
  type MediaSearchQuery,
  type MediaSearchResponse,
  type PdfIntakeResponse,
  type WebIntakeResponse,
  type YoutubeResponse,
} from '@shared/api';

export type Result<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export const SERVER_UNREACHABLE_MESSAGE = 'The Razai server is not reachable. Ingestion is unavailable; everything else works offline.';

const base = (): string => ((import.meta.env?.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');

const failure = (code: ApiErrorCode, message?: string, retryable = true): Result<never> => ({
  ok: false,
  error: { code, message: message ?? ERROR_MESSAGES[code], retryable },
});

export interface CallOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

async function call<S extends z.ZodType>(path: string, init: RequestInit, schema: S, opts: CallOptions = {}): Promise<Result<z.infer<S>>> {
  const f = opts.fetchImpl ?? globalThis.fetch;
  let res: Response;
  try {
    res = await f(`${base()}${path}`, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000) });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') return failure('FETCH_TIMEOUT', 'The Razai server took too long to respond.');
    return failure('FETCH_FAILED', SERVER_UNREACHABLE_MESSAGE);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    // A proxy error page or an empty body: the API itself is not answering.
    return failure('FETCH_FAILED', SERVER_UNREACHABLE_MESSAGE);
  }
  const ok = schema.safeParse(json);
  if (res.ok && ok.success) return { ok: true, value: ok.data };
  const err = ErrorEnvelopeSchema.safeParse(json);
  if (err.success) return { ok: false, error: err.data.error };
  return failure('INTERNAL', 'The server returned an unexpected response.', false);
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  health: (o?: CallOptions): Promise<Result<HealthResponse>> => call('/api/health', { method: 'GET' }, HealthResponseSchema, { timeoutMs: 5_000, ...o }),
  intakeWeb: (url: string, o?: CallOptions): Promise<Result<WebIntakeResponse>> => call('/api/intake/web', json({ url }), WebIntakeResponseSchema, o),
  intakePdf: (file: Blob, filename: string, o?: CallOptions): Promise<Result<PdfIntakeResponse>> => {
    const form = new FormData();
    form.append('file', file, filename);
    return call('/api/intake/pdf', { method: 'POST', body: form }, PdfIntakeResponseSchema, { timeoutMs: 60_000, ...o });
  },
  youtube: (url: string, o?: CallOptions): Promise<Result<YoutubeResponse>> => call('/api/media/youtube', json({ url }), YoutubeResponseSchema, o),
  mediaSearch: (query: MediaSearchQuery, userKey?: string, o?: CallOptions): Promise<Result<MediaSearchResponse>> => {
    const qs = new URLSearchParams({ provider: query.provider, q: query.q, ...(query.kind ? { kind: query.kind } : {}) });
    return call(`/api/media/search?${qs}`, { method: 'GET', ...(userKey ? { headers: { 'x-user-key': userKey } } : {}) }, MediaSearchResponseSchema, o);
  },
};

export const apiBase = base;
