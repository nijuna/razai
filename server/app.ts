/**
 * Stateless Express API (design §7). No user data, sessions, or disk writes.
 * The only in-memory state is the rate-limit counter.
 */
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { envelope, errorHandler } from './lib/errors.js';
import { consoleSink, requestLogger, type LogSink } from './lib/logger.js';
import { intakeRouter, type IntakeDeps } from './routes/intake.js';
import { mediaRouter, type MediaDeps } from './routes/media.js';
import { aiRouter, type AiDeps } from './routes/ai.js';

export const API_VERSION = '0.3.0';
export type { ApiErrorBody } from './lib/types.js';

export interface AppOptions {
  /** Origins allowed by CORS. Defaults to the comma-separated `ALLOWED_ORIGINS` env var. */
  allowedOrigins?: string[];
  rateLimit?: { windowMs: number; limit: number; aiLimit: number } | false;
  log?: LogSink;
  trustProxy?: number | boolean | string;
  intake?: IntakeDeps;
  media?: MediaDeps;
  ai?: AiDeps;
}

export const DEFAULT_RATE_LIMIT = { windowMs: 60_000, limit: 60, aiLimit: 10 };

export function originsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

export function createApp(opts: AppOptions = {}): Express {
  const app = express();
  const log = opts.log ?? consoleSink;
  const allowed = new Set(opts.allowedOrigins ?? originsFromEnv());

  app.disable('x-powered-by');
  if (opts.trustProxy !== undefined) app.set('trust proxy', opts.trustProxy);
  app.use(requestLogger(log));
  // The API returns JSON only; a restrictive CSP is safe here.
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(
    cors({
      // Requests without an Origin (curl, health checks) are allowed; browsers must match the allowlist.
      origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'X-User-Key'],
      maxAge: 600,
    }),
  );

  const rl = opts.rateLimit === undefined ? DEFAULT_RATE_LIMIT : opts.rateLimit;
  if (rl) {
    const limiter = (limit: number) =>
      rateLimit({
        windowMs: rl.windowMs,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: (_req, res) => void res.status(429).json(envelope('RATE_LIMITED')),
      });
    app.use('/api/ai', limiter(rl.aiLimit));
    app.use('/api', limiter(rl.limit));
  }

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, version: API_VERSION });
  });
  app.use('/api/intake', intakeRouter(opts.intake));
  app.use('/api/media', mediaRouter(opts.media));
  app.use('/api/ai', aiRouter(opts.ai));

  app.use('/api', (_req, res) => {
    res.status(404).json(envelope('NOT_FOUND'));
  });
  app.use(errorHandler(log));
  return app;
}
