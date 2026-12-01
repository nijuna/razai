import type { RequestHandler } from 'express';

export type LogSink = (line: string) => void;
export const consoleSink: LogSink = (line) => console.log(line);

/**
 * Request log: method, path without the query string, status, and duration.
 * Never headers (API keys travel in `X-User-Key`), bodies, or query strings,
 * which can contain user URLs (design §7.3).
 */
export function requestLogger(sink: LogSink): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    // Capture before routing rewrites req.url for mounted routers.
    const path = (req.originalUrl || req.url).split('?')[0]!;
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      sink(JSON.stringify({ method: req.method, path, status: res.statusCode, ms: Math.round(ms) }));
    });
    next();
  };
}
