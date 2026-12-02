import { describe, expect, it, vi } from 'vitest';
import { MockAgent } from 'undici';
import { consoleSink } from './logger.js';
import { systemLookup } from './ssrf.js';
import { safeFetch } from './safeFetch.js';
import { ApiFailure } from './errors.js';

describe('server/lib remaining paths', () => {
  it('consoleSink writes one line to stdout', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    consoleSink('{"path":"/api/health"}');
    expect(spy).toHaveBeenCalledWith('{"path":"/api/health"}');
    spy.mockRestore();
  });

  it('systemLookup resolves through the OS resolver and reports every address', async () => {
    const r = await systemLookup('localhost');
    expect(r.length).toBeGreaterThan(0);
    for (const a of r) expect(['127.0.0.1', '::1']).toContain(a.address);
  });

  it('maps an aborted upstream request to FETCH_TIMEOUT and other socket errors to FETCH_FAILED', async () => {
    const dns = async () => [{ address: '93.184.216.34', family: 4 as const }];
    const run = async (err: Error) => {
      const m = new MockAgent();
      m.disableNetConnect();
      m.get('https://example.com').intercept({ path: '/', method: 'GET' }).replyWithError(err);
      try {
        await safeFetch('https://example.com/', { maxBytes: 1024, accept: ['text/html'], lookup: dns, dispatcherFor: () => m });
        return null;
      } catch (e) {
        return e instanceof ApiFailure ? e.code : String(e);
      } finally {
        await m.close();
      }
    };
    expect(await run(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe('FETCH_TIMEOUT');
    expect(await run(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe('FETCH_FAILED');
  });
});
