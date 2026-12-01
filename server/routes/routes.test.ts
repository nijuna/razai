import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MockAgent } from 'undici';
import { createApp } from '../app.js';
import type { LookupAll } from '../lib/ssrf.js';
import { normaliseSegments, youtubeOnlyFetch, type TranscriptFetcher } from '../lib/transcripts.js';
import { makePdf } from '../test/pdfFixture.js';
import { parseYoutubeVideoId } from '../../shared/api.js';

const quiet = () => {};
const dns: LookupAll = async (h) => {
  if (h === 'news.example') return [{ address: '93.184.216.34', family: 4 }];
  throw new Error('ENOTFOUND');
};

let mock: MockAgent | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

function webApp(pages: Record<string, { status?: number; body: string; type?: string }>) {
  const m = new MockAgent();
  m.disableNetConnect();
  mock = m;
  for (const [path, p] of Object.entries(pages)) {
    m.get('https://news.example')
      .intercept({ path, method: 'GET' })
      .reply(p.status ?? 200, p.body, { headers: { 'content-type': p.type ?? 'text/html; charset=utf-8' } });
  }
  return createApp({ log: quiet, rateLimit: false, intake: { fetch: { lookup: dns, dispatcherFor: () => m } } });
}

const ARTICLE = `<!doctype html><html><head><title>The Pigeonhole Principle</title></head><body>
<nav>Home | About</nav>
<article><h1>The Pigeonhole Principle</h1>
<p>If n items are placed into m containers and n is greater than m, then at least one container holds more than one item. This simple counting argument appears throughout discrete mathematics.</p>
<h2>Classic examples</h2>
<p>Among any thirteen people, two share a birth month. In any set of n plus one integers chosen from one to two n, two of them are consecutive and therefore coprime. See <a href="/proofs">more proofs</a> and <a href="javascript:alert(1)">this</a>.</p>
<img src="https://tracker.example/pixel.gif"><script>alert(1)</script>
<h2>Proof technique</h2>
<p>Pigeonhole arguments are usually proofs by contradiction: assume every container holds at most one item, count, and reach more items than the containers can hold.</p>
</article></body></html>`;

/** An error response must never carry content-like fields built from the request. */
function expectPureError(body: Record<string, unknown>, code: string, ...mustNotContain: string[]) {
  expect(body.ok).toBe(false);
  expect((body.error as { code: string }).code).toBe(code);
  for (const k of ['title', 'markdown', 'sections', 'pages', 'segments', 'text']) expect(body).not.toHaveProperty(k);
  const raw = JSON.stringify(body);
  for (const s of mustNotContain) expect(raw).not.toContain(s);
}

describe('POST /api/intake/web', () => {
  it('extracts a readable article as Markdown sections with absolute, safe links and no images or scripts', async () => {
    const res = await request(webApp({ '/pigeonhole': { body: ARTICLE } })).post('/api/intake/web').send({ url: 'https://news.example/pigeonhole' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.title).toBe('The Pigeonhole Principle');
    expect(res.body.sections.map((s: { heading: string }) => s.heading)).toEqual(expect.arrayContaining(['Classic examples', 'Proof technique']));
    expect(res.body.markdown).toContain('[more proofs](https://news.example/proofs)');
    expect(res.body.markdown).not.toContain('javascript:');
    expect(res.body.markdown).not.toContain('tracker.example');
    expect(res.body.markdown).not.toContain('alert(1)');
  });

  it('returns READABILITY_EMPTY for pages with under 200 characters of text', async () => {
    const res = await request(webApp({ '/thin': { body: '<html><body><p>Subscribe now.</p></body></html>' } }))
      .post('/api/intake/web')
      .send({ url: 'https://news.example/thin' });
    expect(res.status).toBe(422);
    expectPureError(res.body, 'READABILITY_EMPTY', 'news.example/thin');
  });

  it('blocks private addresses before fetching and never echoes the URL as content', async () => {
    const app = createApp({ log: quiet, rateLimit: false });
    for (const url of ['http://127.0.0.1/admin', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd']) {
      const res = await request(app).post('/api/intake/web').send({ url });
      expect(res.status).toBe(400);
      expectPureError(res.body, 'URL_BLOCKED', url);
    }
  });

  it('maps upstream failures to structured errors', async () => {
    const app = webApp({ '/gone': { status: 404, body: 'nope' }, '/json': { body: '{}', type: 'application/json' } });
    const gone = await request(app).post('/api/intake/web').send({ url: 'https://news.example/gone' });
    expect([gone.status, gone.body.error.code, gone.body.error.retryable]).toEqual([502, 'FETCH_FAILED', true]);
    const json = await request(app).post('/api/intake/web').send({ url: 'https://news.example/json' });
    expectPureError(json.body, 'UNSUPPORTED_CONTENT_TYPE');
    const missing = await request(app).post('/api/intake/web').send({});
    expectPureError(missing.body, 'INVALID_INPUT');
  });
});

describe('POST /api/intake/pdf', () => {
  const app = () => createApp({ log: quiet, rateLimit: false });

  it('returns per-page text', async () => {
    const pdf = makePdf(['Virtual memory gives each process a private address space.', 'A page table maps virtual pages to physical frames.']);
    const res = await request(app()).post('/api/intake/pdf').attach('file', pdf, { filename: 'vm.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, pageCount: 2 });
    expect(res.body.pages.map((p: { page: number }) => p.page)).toEqual([1, 2]);
    expect(res.body.pages[1].text).toContain('page table');
  });

  it('returns PDF_NO_TEXT_LAYER for a PDF without text', async () => {
    const res = await request(app()).post('/api/intake/pdf').attach('file', makePdf(['', '']), { filename: 'Scanned Lecture 7.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(422);
    expectPureError(res.body, 'PDF_NO_TEXT_LAYER', 'Scanned Lecture 7');
  });

  it('rejects files without a PDF header, without using the filename as content', async () => {
    const res = await request(app())
      .post('/api/intake/pdf')
      .attach('file', Buffer.from('Binary search trees are great. '.repeat(20)), { filename: 'Binary Search Trees Lecture.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(415);
    expectPureError(res.body, 'UNSUPPORTED_CONTENT_TYPE', 'Binary Search Trees Lecture', 'Binary search trees are great');
  });

  it('returns PDF_PARSE_FAILED for a corrupt PDF', async () => {
    const res = await request(app()).post('/api/intake/pdf').attach('file', Buffer.from('%PDF-1.4\n%garbage\n'), { filename: 'x.pdf' });
    expect(res.status).toBe(422);
    expect(['PDF_PARSE_FAILED', 'PDF_NO_TEXT_LAYER']).toContain(res.body.error.code);
    expectPureError(res.body, res.body.error.code);
  });

  it('rejects missing and oversized uploads', async () => {
    const none = await request(app()).post('/api/intake/pdf').field('note', 'x');
    expectPureError(none.body, 'INVALID_INPUT');
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(15 * 1024 * 1024 + 10, 0x20)]);
    const res = await request(app()).post('/api/intake/pdf').attach('file', big, { filename: 'big.pdf' });
    expect(res.status).toBe(413);
    expectPureError(res.body, 'TOO_LARGE');
  });
});

describe('POST /api/media/youtube', () => {
  const ok: TranscriptFetcher = async () => ({ lang: 'en', segments: [{ startSec: 0, text: 'Welcome.' }, { startSec: 862, text: 'AVL trees.' }] });
  const app = (transcripts: TranscriptFetcher, transcriptTimeoutMs?: number) =>
    createApp({ log: quiet, rateLimit: false, media: { transcripts, ...(transcriptTimeoutMs ? { transcriptTimeoutMs } : {}) } });

  it('returns timestamped segments for an allowlisted URL', async () => {
    const res = await request(app(ok)).post('/api/media/youtube').send({ url: 'https://youtu.be/dQw4w9WgXcQ?t=10' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      videoId: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      lang: 'en',
      segments: [{ startSec: 0, text: 'Welcome.' }, { startSec: 862, text: 'AVL trees.' }],
    });
  });

  it('rejects non-YouTube URLs', async () => {
    for (const url of ['https://vimeo.com/123', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', 'javascript:alert(1)']) {
      const res = await request(app(ok)).post('/api/media/youtube').send({ url });
      expectPureError(res.body, 'YOUTUBE_INVALID_URL', url);
    }
  });

  it('returns YOUTUBE_TRANSCRIPT_UNAVAILABLE on failure, empty result, or timeout', async () => {
    const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const failing: TranscriptFetcher = async () => {
      throw new Error('Transcript is disabled');
    };
    const empty: TranscriptFetcher = async () => ({ lang: 'en', segments: [] });
    const slow: TranscriptFetcher = () => new Promise((r) => setTimeout(() => r({ lang: 'en', segments: [{ startSec: 0, text: 'x' }] }), 500));
    for (const [fetcher, timeout] of [[failing], [empty], [slow, 30]] as const) {
      const res = await request(app(fetcher, timeout)).post('/api/media/youtube').send({ url });
      expect(res.status).toBe(422);
      expectPureError(res.body, 'YOUTUBE_TRANSCRIPT_UNAVAILABLE', 'dQw4w9WgXcQ');
    }
  });

  it('parses video IDs from every supported URL form', () => {
    expect(parseYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeVideoId('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeVideoId('https://user@www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYoutubeVideoId('https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('normalises library offsets (milliseconds or seconds) and decodes entities', () => {
    expect(normaliseSegments([{ text: 'It&#39;s', offset: 862_000, duration: 2500 }])).toEqual([{ startSec: 862, text: "It's" }]);
    expect(normaliseSegments([{ text: 'A &amp; B', offset: 12.5, duration: 2.5 }])).toEqual([{ startSec: 12.5, text: 'A & B' }]);
  });

  it('restricts the transcript library to YouTube hosts', async () => {
    await expect(youtubeOnlyFetch('https://evil.example/timedtext')).rejects.toThrow('Blocked');
    await expect(youtubeOnlyFetch('http://www.youtube.com/')).rejects.toThrow('Blocked');
  });
});
