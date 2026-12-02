import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { MockAgent, request } from 'undici';
import { ApiFailure } from './errors.js';
import { pinnedAgent, safeFetch, type SafeFetchOptions } from './safeFetch.js';
import type { LookupAll, ResolvedAddress } from './ssrf.js';

const PUBLIC = '93.184.216.34';
const dns: LookupAll = async (host) => {
  const table: Record<string, string> = { 'example.com': PUBLIC, 'other.example': '93.184.216.35', 'evil.example': '10.0.0.7' };
  const a = table[host];
  if (!a) throw new Error('ENOTFOUND');
  return [{ address: a, family: 4 }];
};

let mock: MockAgent | undefined;
const pinnedTo: ResolvedAddress[] = [];
afterEach(async () => {
  pinnedTo.length = 0;
  await mock?.close();
  mock = undefined;
});

function setup(): SafeFetchOptions & { m: MockAgent } {
  const m = new MockAgent();
  m.disableNetConnect();
  mock = m;
  return {
    maxBytes: 1024,
    accept: ['text/html'],
    lookup: dns,
    dispatcherFor: (addr) => {
      pinnedTo.push(addr);
      return m;
    },
    m,
  };
}

const failCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof ApiFailure ? e.code : `UNEXPECTED:${String(e)}`;
  }
};
const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };

describe('safeFetch', () => {
  it('fetches a public page through a dispatcher pinned to the vetted address', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/a', method: 'GET' }).reply(200, '<p>ok</p>', html);
    const r = await safeFetch('https://example.com/a', opts);
    expect(r.body.toString()).toBe('<p>ok</p>');
    expect(r.contentType).toBe('text/html');
    expect(pinnedTo).toEqual([{ address: PUBLIC, family: 4 }]);
  });

  it('re-validates redirects and blocks a redirect to a private address', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/r', method: 'GET' }).reply(302, '', { headers: { location: 'https://evil.example/admin' } });
    expect(await failCode(safeFetch('https://example.com/r', opts))).toBe('URL_BLOCKED');
  });

  it('blocks a redirect to a literal loopback or metadata address', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/r1', method: 'GET' }).reply(301, '', { headers: { location: 'http://169.254.169.254/latest' } });
    expect(await failCode(safeFetch('https://example.com/r1', opts))).toBe('URL_BLOCKED');
    opts.m.get('https://example.com').intercept({ path: '/r2', method: 'GET' }).reply(307, '', { headers: { location: 'http://[::1]/' } });
    expect(await failCode(safeFetch('https://example.com/r2', opts))).toBe('URL_BLOCKED');
  });

  it('follows up to three redirects, re-resolving each hop', async () => {
    const opts = setup();
    const o = opts.m.get('https://example.com');
    o.intercept({ path: '/1', method: 'GET' }).reply(301, '', { headers: { location: '/2' } });
    o.intercept({ path: '/2', method: 'GET' }).reply(302, '', { headers: { location: 'https://other.example/3' } });
    opts.m.get('https://other.example').intercept({ path: '/3', method: 'GET' }).reply(303, '', { headers: { location: 'https://example.com/4' } });
    o.intercept({ path: '/4', method: 'GET' }).reply(200, 'done', html);
    const r = await safeFetch('https://example.com/1', opts);
    expect(r.url).toBe('https://example.com/4');
    expect(pinnedTo.map((p) => p.address)).toEqual([PUBLIC, PUBLIC, '93.184.216.35', PUBLIC]);
  });

  it('rejects a fourth redirect', async () => {
    const opts = setup();
    const o = opts.m.get('https://example.com');
    for (let i = 1; i <= 4; i++) o.intercept({ path: `/${i}`, method: 'GET' }).reply(302, '', { headers: { location: `/${i + 1}` } });
    expect(await failCode(safeFetch('https://example.com/1', opts))).toBe('FETCH_FAILED');
  });

  it('enforces the size cap from Content-Length and while streaming', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/big', method: 'GET' }).reply(200, 'x'.repeat(2048), html);
    expect(await failCode(safeFetch('https://example.com/big', opts))).toBe('TOO_LARGE');
    opts.m.get('https://example.com').intercept({ path: '/declared', method: 'GET' }).reply(200, 'x', { headers: { 'content-type': 'text/html', 'content-length': '999999' } });
    expect(await failCode(safeFetch('https://example.com/declared', opts))).toBe('TOO_LARGE');
  });

  it('times out slow responses', async () => {
    const opts = { ...setup(), timeoutMs: 50 };
    opts.m.get('https://example.com').intercept({ path: '/slow', method: 'GET' }).reply(200, 'late', html).delay(500);
    expect(await failCode(safeFetch('https://example.com/slow', opts))).toBe('FETCH_TIMEOUT');
  });

  it('rejects unexpected content types and non-2xx statuses', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/json', method: 'GET' }).reply(200, '{}', { headers: { 'content-type': 'application/json' } });
    expect(await failCode(safeFetch('https://example.com/json', opts))).toBe('UNSUPPORTED_CONTENT_TYPE');
    opts.m.get('https://example.com').intercept({ path: '/404', method: 'GET' }).reply(404, 'no', html);
    expect(await failCode(safeFetch('https://example.com/404', opts))).toBe('FETCH_FAILED');
  });

  it('fails closed before any connection for blocked or unresolvable URLs', async () => {
    const opts = setup();
    expect(await failCode(safeFetch('http://10.0.0.1/', opts))).toBe('URL_BLOCKED');
    expect(await failCode(safeFetch('https://evil.example/', opts))).toBe('URL_BLOCKED');
    expect(await failCode(safeFetch('https://nowhere.example/', opts))).toBe('FETCH_FAILED');
    expect(pinnedTo).toEqual([]);
  });
});

describe('safeFetch redirect audit (Task 28)', () => {
  it('re-validates protocol-relative, non-http, and localhost redirects', async () => {
    for (const location of ['//127.0.0.1/admin', 'file:///etc/passwd', 'http://localhost/', 'gopher://example.com/', 'https://user:pw@example.com/']) {
      const opts = setup();
      opts.m.get('https://example.com').intercept({ path: '/r', method: 'GET' }).reply(302, '', { headers: { location } });
      expect([location, await failCode(safeFetch('https://example.com/r', opts))]).toEqual([location, 'URL_BLOCKED']);
    }
  });

  it('treats a 3xx without Location as a failure, not as content', async () => {
    const opts = setup();
    opts.m.get('https://example.com').intercept({ path: '/r', method: 'GET' }).reply(302, 'moved', html);
    expect(await failCode(safeFetch('https://example.com/r', opts))).toBe('FETCH_FAILED');
  });

  it('accepts exactly three redirects', async () => {
    const opts = setup();
    const o = opts.m.get('https://example.com');
    for (let i = 1; i <= 3; i++) o.intercept({ path: `/${i}`, method: 'GET' }).reply(302, '', { headers: { location: `/${i + 1}` } });
    o.intercept({ path: '/4', method: 'GET' }).reply(200, 'ok', html);
    expect((await safeFetch('https://example.com/1', opts)).body.toString()).toBe('ok');
  });
});

describe('pinnedAgent', () => {
  it('connects to the pinned IP regardless of what the hostname resolves to', async () => {
    const server = http.createServer((req, res) => res.end(`host=${req.headers.host}`));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const { port } = server.address() as AddressInfo;
    const agent = pinnedAgent({ address: '127.0.0.1', family: 4 });
    try {
      // "pinned.invalid" never resolves in DNS; the agent must still reach the pinned address.
      const res = await request(`http://pinned.invalid:${port}/`, { dispatcher: agent });
      expect(await res.body.text()).toBe(`host=pinned.invalid:${port}`);
    } finally {
      await agent.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
