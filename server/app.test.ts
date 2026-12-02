import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

const quiet = () => {};

describe('server app', () => {
  it('reports health with security headers and no x-powered-by', async () => {
    const res = await request(createApp({ log: quiet })).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, version: '0.3.0' });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('returns the error envelope for unknown routes, bad JSON, and oversized bodies', async () => {
    const app = createApp({ log: quiet });
    const nf = await request(app).get('/api/nope');
    expect(nf.status).toBe(404);
    expect(nf.body).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'Unknown API route.', retryable: false } });
    const bad = await request(app).post('/api/intake/web').set('content-type', 'application/json').send('{');
    expect([bad.status, bad.body.error.code]).toEqual([400, 'INVALID_INPUT']);
    const big = await request(app).post('/api/intake/web').send({ url: 'a'.repeat(300 * 1024) });
    expect([big.status, big.body.error.code]).toEqual([413, 'TOO_LARGE']);
  });

  it('allows only configured CORS origins', async () => {
    const app = createApp({ log: quiet, allowedOrigins: ['https://razai.app'] });
    const ok = await request(app).get('/api/health').set('Origin', 'https://razai.app');
    expect(ok.headers['access-control-allow-origin']).toBe('https://razai.app');
    const denied = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await request(app).options('/api/intake/web').set('Origin', 'https://razai.app').set('Access-Control-Request-Method', 'POST');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-headers']).toContain('X-User-Key');
  });

  it('rate-limits with the RATE_LIMITED envelope', async () => {
    const app = createApp({ log: quiet, rateLimit: { windowMs: 60_000, limit: 3, aiLimit: 1 } });
    for (let i = 0; i < 3; i++) expect((await request(app).get('/api/health')).status).toBe(200);
    const limited = await request(app).get('/api/health');
    expect(limited.status).toBe(429);
    expect(limited.body.error).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
  });

  it('never logs API keys, request bodies, or query strings', async () => {
    const lines: string[] = [];
    const app = createApp({ log: (l) => lines.push(l) });
    const secret = 'sk-test-SECRET-123456';
    await request(app).post(`/api/intake/web?key=${secret}`).set('X-User-Key', secret).send({ url: `http://127.0.0.1/?k=${secret}` });
    await request(app).get(`/api/nope?token=${secret}`).set('X-User-Key', secret).set('Authorization', `Bearer ${secret}`);
    await request(app).post('/api/intake/web').set('X-User-Key', secret).set('content-type', 'application/json').send(`{"url": "${secret}`);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const l of lines) {
      expect(l).not.toContain(secret);
      expect(l).not.toContain('127.0.0.1');
    }
    expect(JSON.parse(lines[1]!)).toMatchObject({ method: 'GET', path: '/api/nope', status: 404 });
  });

  it('sends hardened security headers on API responses', async () => {
    const res = await request(createApp({ log: quiet })).get('/api/health');
    const h = res.headers;
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['x-frame-options']).toBe('SAMEORIGIN');
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['x-dns-prefetch-control']).toBe('off');
  });

  it('never logs X-User-Key on any route, including failures', async () => {
    const lines: string[] = [];
    const app = createApp({ log: (l) => lines.push(l), rateLimit: false });
    const key = ['sk-', 'proj-', 'LOGCHECK', 'abcdefghijklmnopqrstuvwxyz', '0123'].join(''); // assembled so no key-shaped literal is in source
    for (const [method, path] of [['get', '/api/health'], ['post', '/api/ai/chat'], ['get', '/api/media/search?provider=tmdb&q=x'], ['post', '/api/intake/web'], ['post', '/api/media/youtube'], ['get', '/api/missing']] as const) {
      await request(app)[method](path).set('X-User-Key', key).set('Authorization', `Bearer ${key}`).send({ url: `http://10.0.0.1/?k=${key}` });
    }
    expect(lines.length).toBeGreaterThanOrEqual(6);
    expect(lines.join('\n')).not.toContain(key);
    expect(lines.join('\n')).not.toContain('LOGCHECK');
  });
});

