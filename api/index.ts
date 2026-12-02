/**
 * Vercel serverless entrypoint (all-in-one deployment). Vercel rewrites every
 * `/api/*` request here; the Express app routes it by its original path.
 *
 * It imports the compiled server from `dist-server/` (produced by
 * `npm run build`), so the function runs the same Node 22 ESM output as
 * `server/index.ts`, which remains the entrypoint for standalone Node hosts.
 */
import { createApp, originsFromEnv } from '../dist-server/server/app.js';

// One proxy hop (Vercel's edge) so rate limiting keys on the client IP.
export default createApp({ allowedOrigins: originsFromEnv(), trustProxy: 1 });
