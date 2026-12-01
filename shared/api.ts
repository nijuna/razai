/**
 * Request/response contracts shared by `server/` and `src/data/api.ts`
 * (design §7.1). Every failure uses the same error envelope.
 */
import { z } from 'zod';

export const API_ERROR_CODES = [
  'INVALID_INPUT',
  'NOT_FOUND',
  'URL_BLOCKED',
  'FETCH_FAILED',
  'FETCH_TIMEOUT',
  'TOO_LARGE',
  'UNSUPPORTED_CONTENT_TYPE',
  'READABILITY_EMPTY',
  'PDF_PARSE_FAILED',
  'PDF_NO_TEXT_LAYER',
  'YOUTUBE_INVALID_URL',
  'YOUTUBE_TRANSCRIPT_UNAVAILABLE',
  'PROVIDER_ERROR',
  'AI_KEY_MISSING',
  'AI_PROVIDER_ERROR',
  'RATE_LIMITED',
  'INTERNAL',
] as const;

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ErrorEnvelopeSchema = z.object({ ok: z.literal(false), error: ApiErrorSchema });
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export const MAX_URL_LENGTH = 2048;
export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_WEB_BYTES = 5 * 1024 * 1024;
export const MIN_ARTICLE_CHARS = 200;

const UrlString = z.string().trim().min(1).max(MAX_URL_LENGTH);

// ---------- Health ----------

export const HealthResponseSchema = z.object({ ok: z.literal(true), version: z.string() });
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// ---------- POST /api/intake/web ----------

export const WebIntakeRequestSchema = z.object({ url: UrlString });
export type WebIntakeRequest = z.infer<typeof WebIntakeRequestSchema>;

export const WebSectionSchema = z.object({ heading: z.string(), text: z.string() });
export const WebIntakeResponseSchema = z.object({
  ok: z.literal(true),
  url: z.string(),
  title: z.string(),
  byline: z.string().optional(),
  siteName: z.string().optional(),
  markdown: z.string(),
  sections: z.array(WebSectionSchema).min(1),
});
export type WebIntakeResponse = z.infer<typeof WebIntakeResponseSchema>;

// ---------- POST /api/intake/pdf ----------

export const PdfIntakeResponseSchema = z.object({
  ok: z.literal(true),
  title: z.string().optional(),
  pageCount: z.number().int().nonnegative(),
  pages: z.array(z.object({ page: z.number().int().positive(), text: z.string() })).min(1),
});
export type PdfIntakeResponse = z.infer<typeof PdfIntakeResponseSchema>;

// ---------- POST /api/media/youtube ----------

export const YoutubeRequestSchema = z.object({ url: UrlString });
export const YoutubeResponseSchema = z.object({
  ok: z.literal(true),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  url: z.string(),
  lang: z.string(),
  segments: z.array(z.object({ startSec: z.number().nonnegative(), text: z.string() })).min(1),
});
export type YoutubeResponse = z.infer<typeof YoutubeResponseSchema>;

// ---------- Helpers ----------

export const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'] as const;

/** Extract an 11-character video ID from an allowlisted YouTube URL, or null. */
export function parseYoutubeVideoId(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || (u.port && u.port !== '443' && u.port !== '80')) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!(YOUTUBE_HOSTS as readonly string[]).includes(host)) return null;
  const ID = /^[A-Za-z0-9_-]{11}$/;
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else {
    const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname);
    id = m?.[1] ?? null;
  }
  return id && ID.test(id) ? id : null;
}

export const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  INVALID_INPUT: 'The request is not valid.',
  NOT_FOUND: 'Unknown API route.',
  URL_BLOCKED: 'This address cannot be fetched. Only public http and https addresses are allowed.',
  FETCH_FAILED: 'The page could not be fetched.',
  FETCH_TIMEOUT: 'The page took too long to respond.',
  TOO_LARGE: 'The content is larger than the allowed size.',
  UNSUPPORTED_CONTENT_TYPE: 'The address did not return an HTML page.',
  READABILITY_EMPTY: 'No readable article text was found on this page.',
  PDF_PARSE_FAILED: 'The PDF could not be read.',
  PDF_NO_TEXT_LAYER: 'This PDF has no text layer. Scanned PDFs are not supported.',
  YOUTUBE_INVALID_URL: 'Enter a YouTube video address (youtube.com/watch?v=… or youtu.be/…).',
  YOUTUBE_TRANSCRIPT_UNAVAILABLE: 'No transcript is available for this video. Paste a transcript to continue.',
  PROVIDER_ERROR: 'The metadata provider returned an error.',
  AI_KEY_MISSING: 'Add an API key in Settings to use generated answers.',
  AI_PROVIDER_ERROR: 'The AI provider returned an error.',
  RATE_LIMITED: 'Too many requests. Wait a minute and try again.',
  INTERNAL: 'Internal server error.',
};

export const RETRYABLE: ReadonlySet<ApiErrorCode> = new Set(['FETCH_FAILED', 'FETCH_TIMEOUT', 'PROVIDER_ERROR', 'AI_PROVIDER_ERROR', 'RATE_LIMITED', 'INTERNAL']);
