/** Vercel all-in-one deployment: `vercel.json` shape and the `api/index.ts` entrypoint. */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import request from 'supertest';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

interface VercelConfig {
  buildCommand: string;
  outputDirectory: string;
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}
const config = JSON.parse(readFileSync(root('vercel.json'), 'utf8')) as VercelConfig;
const header = (source: string, key: string) => config.headers.find((h) => h.source === source)?.headers.find((x) => x.key === key)?.value;

describe('vercel.json', () => {
  it('builds with npm, serves dist/, and rewrites /api/* to the function', () => {
    expect(config.buildCommand).toBe('npm run build');
    expect(config.outputDirectory).toBe('dist');
    expect(config.rewrites).toEqual([{ source: '/api/(.*)', destination: '/api/index' }]);
  });

  it('sets the security headers from design §10', () => {
    expect(header('/(.*)', 'X-Content-Type-Options')).toBe('nosniff');
    expect(header('/(.*)', 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header('/(.*)', 'Permissions-Policy')).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
    const csp = header('/((?!api/).*)', 'Content-Security-Policy')!;
    for (const d of ["default-src 'self'", "connect-src 'self'", 'img-src \'self\' data: https:', 'frame-src https://www.youtube-nocookie.com', "style-src 'self' 'unsafe-inline'", "font-src 'self'", "object-src 'none'"]) {
      expect(csp).toContain(d);
    }
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
  });

  it('keeps the built index.html free of inline scripts, which the CSP would block', () => {
    const html = root('dist/index.html');
    if (!existsSync(html)) return;
    expect(readFileSync(html, 'utf8')).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  });
});

describe.skipIf(!existsSync(root('dist-server/server/app.js')))('api/index.ts (requires npm run build)', () => {
  it('exports the compiled Express app with proxy trust and the API routes', async () => {
    const { default: app } = await import('../../api/index.ts');
    expect(app.get('trust proxy')).toBe(1);
    const res = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.7');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    const blocked = await request(app).post('/api/intake/web').send({ url: 'http://169.254.169.254/' });
    expect(blocked.body.error.code).toBe('URL_BLOCKED');
  });
});
