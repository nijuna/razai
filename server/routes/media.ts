import { Router } from 'express';
import { MediaSearchQuerySchema, YoutubeRequestSchema, parseYoutubeVideoId, type MediaSearchResponse, type YoutubeResponse } from '../../shared/api.js';
import { searchMedia } from '../lib/mediaSearch.js';
import type { SafeFetchOptions } from '../lib/safeFetch.js';
import { ApiFailure, route } from '../lib/errors.js';
import { libraryTranscripts, TRANSCRIPT_TIMEOUT_MS, type TranscriptFetcher } from '../lib/transcripts.js';

export interface MediaDeps {
  transcripts?: TranscriptFetcher;
  fetch?: Pick<SafeFetchOptions, 'lookup' | 'dispatcherFor' | 'timeoutMs'>;
  transcriptTimeoutMs?: number;
}

export function mediaRouter(deps: MediaDeps = {}): Router {
  const r = Router();
  const fetchTranscript = deps.transcripts ?? libraryTranscripts;
  const timeoutMs = deps.transcriptTimeoutMs ?? TRANSCRIPT_TIMEOUT_MS;

  r.post(
    '/youtube',
    route(async (req, res) => {
      const body = YoutubeRequestSchema.safeParse(req.body);
      if (!body.success) throw new ApiFailure('INVALID_INPUT', 'Send JSON with a "url" field.');
      const videoId = parseYoutubeVideoId(body.data.url);
      if (!videoId) throw new ApiFailure('YOUTUBE_INVALID_URL');
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiFailure('YOUTUBE_TRANSCRIPT_UNAVAILABLE')), timeoutMs);
      });
      try {
        const t = await Promise.race([fetchTranscript(videoId), timeout]);
        if (t.segments.length === 0) throw new ApiFailure('YOUTUBE_TRANSCRIPT_UNAVAILABLE');
        const out: YoutubeResponse = { ok: true, videoId, url: `https://www.youtube.com/watch?v=${videoId}`, lang: t.lang, segments: t.segments };
        res.json(out);
      } catch (e) {
        throw e instanceof ApiFailure ? e : new ApiFailure('YOUTUBE_TRANSCRIPT_UNAVAILABLE');
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  r.get(
    '/search',
    route(async (req, res) => {
      const query = MediaSearchQuerySchema.safeParse(req.query);
      if (!query.success) throw new ApiFailure('INVALID_INPUT', 'Send provider and q query parameters.');
      // Only TMDb uses a key, and only the user's own (D6).
      const key = query.data.provider === 'tmdb' ? req.get('x-user-key')?.trim() || undefined : undefined;
      const results = await searchMedia(query.data, key, deps.fetch);
      const out: MediaSearchResponse = { ok: true, results };
      res.json(out);
    }),
  );

  return r;
}
