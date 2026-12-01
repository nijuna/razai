/**
 * YouTube transcript retrieval (V2.1). English first, then the video's default
 * track. The library's network calls are restricted to YouTube hosts.
 */
import { YoutubeTranscript } from 'youtube-transcript';
import { ApiFailure } from './errors.js';

export interface Transcript {
  lang: string;
  segments: { startSec: number; text: string }[];
}

export type TranscriptFetcher = (videoId: string) => Promise<Transcript>;

const ALLOWED_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|googlevideo\.com)$/i;
export const TRANSCRIPT_TIMEOUT_MS = 15_000;

/** fetch() that refuses anything other than HTTPS YouTube hosts. */
export const youtubeOnlyFetch: typeof fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.test(url.hostname)) {
    return Promise.reject(new Error('Blocked non-YouTube request'));
  }
  return fetch(url, { ...init, redirect: 'error', signal: init?.signal ?? AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS) });
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

/** The library returns milliseconds for srv3 tracks and seconds for classic tracks. */
export function normaliseSegments(items: { text: string; offset: number; duration: number }[]): Transcript['segments'] {
  const inMs = items.some((i) => i.duration > 60 || i.offset > 36_000);
  return items
    .map((i) => ({ startSec: Math.max(0, Math.round((inMs ? i.offset / 1000 : i.offset) * 10) / 10), text: decode(i.text) }))
    .filter((s) => s.text);
}

export const libraryTranscripts: TranscriptFetcher = async (videoId) => {
  const attempt = async (lang?: string) => {
    const items = await YoutubeTranscript.fetchTranscript(videoId, { ...(lang ? { lang } : {}), fetch: youtubeOnlyFetch });
    return { lang: items[0]?.lang ?? lang ?? 'und', segments: normaliseSegments(items) };
  };
  let t: Transcript;
  try {
    t = await attempt('en');
  } catch {
    try {
      t = await attempt();
    } catch {
      throw new ApiFailure('YOUTUBE_TRANSCRIPT_UNAVAILABLE');
    }
  }
  if (t.segments.length === 0) throw new ApiFailure('YOUTUBE_TRANSCRIPT_UNAVAILABLE');
  return t;
};
