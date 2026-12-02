import { describe, expect, it } from 'vitest';
import { STREAM_ABORTED_MESSAGE, STREAM_INTERRUPTED_MESSAGE, streamChat, type ActiveAi } from './ai';

const AI: ActiveAi = { provider: 'openai', model: 'gpt-4o-mini', key: 'sk-test' };
const enc = new TextEncoder();
const msg = [{ role: 'user' as const, content: 'q' }];

/** A fetch that streams the given chunks, then either closes or errors. */
function sseFetch(chunks: string[], end: 'close' | Error = 'close'): typeof fetch {
  return async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(enc.encode(ch));
          if (end === 'close') c.close();
          // Drop the connection after the queued chunks have been read.
          else setTimeout(() => c.error(end), 10);
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );
}

describe('streamChat', () => {
  it('returns the full text for a clean stream, including events split across chunks', async () => {
    const seen: string[] = [];
    const r = await streamChat(AI, msg, { onText: (t) => seen.push(t), fetchImpl: sseFetch(['data: {"text":"Hel', 'lo"}\n\ndata: {"text":" world"}\n', '\ndata: [DONE]\n\n']) });
    expect(r).toEqual({ ok: true, value: 'Hello world' });
    expect(seen).toEqual(['Hello', ' world']);
  });

  it('returns an error, not partial text, when the connection drops mid-stream', async () => {
    const seen: string[] = [];
    const r = await streamChat(AI, msg, { onText: (t) => seen.push(t), fetchImpl: sseFetch(['data: {"text":"Part"}\n\n'], new TypeError('network error')) });
    expect(r).toEqual({ ok: false, error: { code: 'AI_PROVIDER_ERROR', message: STREAM_INTERRUPTED_MESSAGE, retryable: true } });
    expect(seen).toEqual(['Part']);
  });

  it('propagates a mid-stream provider error event even after partial text', async () => {
    const r = await streamChat(AI, msg, { onText: () => {}, fetchImpl: sseFetch(['data: {"text":"Par"}\n\n', 'event: error\ndata: {"code":"AI_PROVIDER_ERROR"}\n\n', 'data: [DONE]\n\n']) });
    expect(r).toMatchObject({ ok: false, error: { code: 'AI_PROVIDER_ERROR', message: STREAM_INTERRUPTED_MESSAGE } });
    const noText = await streamChat(AI, msg, { onText: () => {}, fetchImpl: sseFetch(['event: error\ndata: {}\n\n']) });
    expect(noText).toMatchObject({ ok: false, error: { code: 'AI_PROVIDER_ERROR', message: 'The AI provider returned an error.' } });
  });

  it('reports a cancelled request when aborted during the stream or before the response', async () => {
    const controller = new AbortController();
    const fetchImpl: typeof fetch = async (_u, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(enc.encode('data: {"text":"x"}\n\n'));
            init?.signal?.addEventListener('abort', () => c.error(new DOMException('Aborted', 'AbortError')));
          },
        }),
        { status: 200 },
      );
    const p = streamChat(AI, msg, { onText: () => controller.abort(), signal: controller.signal, fetchImpl });
    expect(await p).toMatchObject({ ok: false, error: { message: STREAM_ABORTED_MESSAGE } });
    const pre = new AbortController();
    pre.abort();
    const r = await streamChat(AI, msg, { onText: () => {}, signal: pre.signal, fetchImpl: () => Promise.reject(new DOMException('Aborted', 'AbortError')) });
    expect(r).toMatchObject({ ok: false, error: { message: STREAM_ABORTED_MESSAGE } });
  });

  it('passes server error envelopes through and maps network failures', async () => {
    const env = { ok: false, error: { code: 'AI_KEY_MISSING', message: 'Add an API key in Settings to use generated answers.', retryable: false } };
    const r = await streamChat(AI, msg, { onText: () => {}, fetchImpl: async () => new Response(JSON.stringify(env), { status: 401 }) });
    expect(r).toEqual({ ok: false, error: env.error });
    const down = await streamChat(AI, msg, { onText: () => {}, fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(down).toMatchObject({ ok: false, error: { code: 'FETCH_FAILED' } });
  });
});
