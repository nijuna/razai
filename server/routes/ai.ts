/**
 * Optional BYOK proxy: POST /api/ai/chat (design §7.1, §8.1). Streams the
 * provider's text as server-sent events: `data: {"text":"…"}`, then
 * `data: [DONE]`. Failures before streaming use the JSON error envelope. The
 * key arrives in `X-User-Key` and is never logged or stored.
 */
import { Router } from 'express';
import { request, type Dispatcher } from 'undici';
import { AiChatRequestSchema } from '../../shared/api.js';
import { ApiFailure, route } from '../lib/errors.js';
import { sseParser, upstreamFor } from '../lib/aiProviders.js';

export interface AiDeps {
  dispatcher?: Dispatcher;
  timeoutMs?: number;
}

export const AI_TIMEOUT_MS = 60_000;

export function aiRouter(deps: AiDeps = {}): Router {
  const r = Router();
  r.post(
    '/chat',
    route(async (req, res) => {
      const key = req.get('x-user-key')?.trim();
      if (!key) throw new ApiFailure('AI_KEY_MISSING');
      if (key.length > 512 || /\s/.test(key)) throw new ApiFailure('INVALID_INPUT', 'The API key format is not valid.');
      const parsed = AiChatRequestSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiFailure('INVALID_INPUT', 'Send provider, model, and messages.');
      const up = upstreamFor(parsed.data, key);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? AI_TIMEOUT_MS);
      res.on('close', () => controller.abort());
      let upstream: Dispatcher.ResponseData;
      try {
        upstream = await request(up.url, {
          method: 'POST',
          headers: up.headers,
          body: JSON.stringify(up.body),
          signal: controller.signal,
          ...(deps.dispatcher ? { dispatcher: deps.dispatcher } : {}),
        });
      } catch {
        clearTimeout(timer);
        throw new ApiFailure('AI_PROVIDER_ERROR', 'The AI provider could not be reached.');
      }
      if (upstream.statusCode >= 400) {
        clearTimeout(timer);
        await upstream.body.dump().catch(() => {});
        const hint = upstream.statusCode === 401 || upstream.statusCode === 403 ? ' Check the API key in Settings.' : upstream.statusCode === 429 ? ' The provider rate limit was reached.' : '';
        throw new ApiFailure('AI_PROVIDER_ERROR', `The AI provider returned HTTP ${upstream.statusCode}.${hint}`);
      }

      res.status(200);
      res.setHeader('content-type', 'text/event-stream; charset=utf-8');
      res.setHeader('cache-control', 'no-cache, no-transform');
      res.setHeader('x-accel-buffering', 'no');
      res.flushHeaders();
      let failed = false;
      const feed = sseParser((data) => {
        if (failed || data === '[DONE]' || !data) return;
        let json: unknown;
        try {
          json = JSON.parse(data);
        } catch {
          return;
        }
        try {
          const text = up.extract(json);
          if (text) res.write(`data: ${JSON.stringify({ text })}\n\n`);
        } catch {
          failed = true;
        }
      });
      try {
        const decoder = new TextDecoder();
        for await (const chunk of upstream.body) {
          feed(decoder.decode(chunk as Buffer, { stream: true }));
          if (failed) break;
        }
      } catch {
        failed = true;
      } finally {
        clearTimeout(timer);
      }
      if (failed) res.write(`event: error\ndata: ${JSON.stringify({ code: 'AI_PROVIDER_ERROR' })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }),
  );
  return r;
}
