/**
 * SSRF-safe HTTP GET (design §7.2): validate → resolve → check every address
 * → connect to the vetted IP only → re-validate each redirect (max 3) →
 * enforce a total timeout and a streamed size cap.
 */
import { Agent, request, type Dispatcher } from 'undici';
import { ApiFailure } from './errors.js';
import { resolvePublicAddress, systemLookup, validateUrl, type LookupAll, type ResolvedAddress } from './ssrf.js';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_REDIRECTS = 3;
export const USER_AGENT = 'RazaiBot/0.1 (+https://github.com/nijuna/razai; study source import)';

export interface SafeFetchOptions {
  maxBytes: number;
  /** Lower-case media types to accept, e.g. `text/html`. Empty accepts any. */
  accept: readonly string[];
  acceptHeader?: string;
  /** Extra request headers (e.g. a user's provider key). Never logged. */
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  lookup?: LookupAll;
  /** Dispatcher that connects only to `address`. Overridable for tests. */
  dispatcherFor?: (address: ResolvedAddress) => Dispatcher;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

/** An undici Agent whose DNS lookup always returns the pre-vetted address (no rebinding window). */
export function pinnedAgent({ address, family }: ResolvedAddress): Agent {
  return new Agent({
    connect: {
      lookup: (_hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
        if (options?.all) cb(null, [{ address, family }]);
        else cb(null, address, family);
      },
    } as never,
  });
}

const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError' || (e as { code?: string }).code === 'UND_ERR_ABORTED');

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const lookup = opts.lookup ?? systemLookup;
  const dispatcherFor = opts.dispatcherFor ?? pinnedAgent;
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let url = validateUrl(rawUrl);
  for (let hop = 0; ; hop++) {
    const address = await resolvePublicAddress(url, lookup);
    const dispatcher = dispatcherFor(address);
    let res: Dispatcher.ResponseData;
    try {
      res = await request(url, {
        method: 'GET',
        dispatcher,
        signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: opts.acceptHeader ?? (opts.accept.length ? opts.accept.join(', ') : '*/*'),
          'accept-language': 'en',
          ...opts.headers,
        },
      });
    } catch (e) {
      await closeQuietly(dispatcher);
      if (signal.aborted || isAbort(e)) throw new ApiFailure('FETCH_TIMEOUT');
      throw new ApiFailure('FETCH_FAILED');
    }
    try {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        await res.body.dump();
        if (hop >= maxRedirects) throw new ApiFailure('FETCH_FAILED', 'The page redirected too many times.');
        const location = Array.isArray(res.headers.location) ? res.headers.location[0]! : res.headers.location;
        url = validateUrl(new URL(location, url).toString());
        continue;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        await res.body.dump();
        throw new ApiFailure('FETCH_FAILED', `The page returned HTTP ${res.statusCode}.`);
      }
      const ct = String(res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (opts.accept.length && !opts.accept.includes(ct)) {
        await res.body.dump();
        throw new ApiFailure('UNSUPPORTED_CONTENT_TYPE');
      }
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > opts.maxBytes) {
        await res.body.dump();
        throw new ApiFailure('TOO_LARGE');
      }
      const chunks: Buffer[] = [];
      let total = 0;
      try {
        for await (const chunk of res.body) {
          total += (chunk as Buffer).length;
          if (total > opts.maxBytes) {
            res.body.destroy();
            throw new ApiFailure('TOO_LARGE');
          }
          chunks.push(chunk as Buffer);
        }
      } catch (e) {
        if (e instanceof ApiFailure) throw e;
        if (signal.aborted || isAbort(e)) throw new ApiFailure('FETCH_TIMEOUT');
        throw new ApiFailure('FETCH_FAILED');
      }
      return { url: url.toString(), status: res.statusCode, contentType: ct, body: Buffer.concat(chunks) };
    } finally {
      await closeQuietly(dispatcher);
    }
  }
}

async function closeQuietly(d: Dispatcher): Promise<void> {
  try {
    if (d instanceof Agent) await d.close();
  } catch {
    /* ignore */
  }
}
