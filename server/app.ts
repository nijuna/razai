/**
 * Stateless Express API (design §7). Version 1 ships only the app factory,
 * health check, JSON 404, and the structured error envelope. Intake, media,
 * AI routes, SSRF guard, CORS allowlist, helmet, and rate limits arrive in task 13.
 */
import express, { type ErrorRequestHandler, type Express } from 'express';

export const API_VERSION = '0.1.0';

export interface ApiErrorBody {
  ok: false;
  error: { code: string; message: string; retryable: boolean };
}

const errorBody = (code: string, message: string, retryable = false): ApiErrorBody => ({
  ok: false,
  error: { code, message, retryable },
});

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, version: API_VERSION });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json(errorBody('NOT_FOUND', 'Unknown API route.'));
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err?.status === 'number' ? err.status : 500;
    if (status === 413) return void res.status(413).json(errorBody('TOO_LARGE', 'Request body is too large.'));
    if (status === 400) return void res.status(400).json(errorBody('INVALID_INPUT', 'Request body is not valid JSON.'));
    res.status(500).json(errorBody('INTERNAL', 'Internal server error.', true));
  };
  app.use(onError);
  return app;
}
