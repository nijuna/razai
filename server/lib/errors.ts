import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ERROR_MESSAGES, RETRYABLE, type ApiErrorCode, type ErrorEnvelope } from '../../shared/api.js';

export const STATUS: Record<ApiErrorCode, number> = {
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  URL_BLOCKED: 400,
  FETCH_FAILED: 502,
  FETCH_TIMEOUT: 504,
  TOO_LARGE: 413,
  UNSUPPORTED_CONTENT_TYPE: 415,
  READABILITY_EMPTY: 422,
  PDF_PARSE_FAILED: 422,
  PDF_NO_TEXT_LAYER: 422,
  YOUTUBE_INVALID_URL: 400,
  YOUTUBE_TRANSCRIPT_UNAVAILABLE: 422,
  PROVIDER_ERROR: 502,
  PROVIDER_KEY_MISSING: 401,
  AI_KEY_MISSING: 401,
  AI_PROVIDER_ERROR: 502,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/** A structured failure. Routes throw these; the error handler turns them into envelopes. */
export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message?: string,
  ) {
    super(message ?? ERROR_MESSAGES[code]);
    this.name = 'ApiFailure';
  }
}

export const envelope = (code: ApiErrorCode, message?: string): ErrorEnvelope => ({
  ok: false,
  error: { code, message: message ?? ERROR_MESSAGES[code], retryable: RETRYABLE.has(code) },
});

/** Wrap an async handler so rejections reach the error handler. */
export const route =
  (fn: (...args: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function errorHandler(log: (line: string) => void): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    let code: ApiErrorCode = 'INTERNAL';
    let message: string | undefined;
    if (err instanceof ApiFailure) {
      code = err.code;
      message = err.message;
    } else if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE' || err?.status === 413) code = 'TOO_LARGE';
    else if (err?.type === 'entity.parse.failed' || err?.status === 400) code = 'INVALID_INPUT';
    // Log the code and error class only: messages can contain user-supplied URLs.
    if (code === 'INTERNAL') log(JSON.stringify({ level: 'error', code, error: err?.name ?? 'Error' }));
    res.status(STATUS[code]).json(envelope(code, message));
  };
}
