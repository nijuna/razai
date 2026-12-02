import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MockAgent } from 'undici';
import { createApp } from '../app.js';
import type { LookupAll } from '../lib/ssrf.js';
import { THESPORTSDB_PUBLIC_KEY } from '../lib/mediaSearch.js';

const quiet = () => {};
const PUBLIC: Record<string, string> = {
  'openlibrary.org': '207.241.224.2',
  'itunes.apple.com': '17.253.144.10',
  'api.jikan.moe': '104.21.0.10',
  'www.thesportsdb.com': '104.26.0.10',
  'api.themoviedb.org': '13.224.0.10',
};
const dns: LookupAll = async (h) => {
  const a = PUBLIC[h];
  if (!a) throw new Error('ENOTFOUND');
  return [{ address: a, family: 4 }];
};

let mock: MockAgent | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});
const newMock = () => {
  const m = new MockAgent();
  m.disableNetConnect();
  mock = m;
  return m;
};
const json = { headers: { 'content-type': 'application/json; charset=utf-8' } };
const mediaApp = (m: MockAgent, log: (l: string) => void = quiet) =>
  createApp({ log, rateLimit: false, media: { fetch: { lookup: dns, dispatcherFor: () => m } } });

describe('GET /api/media/search', () => {
  it('maps Open Library books', async () => {
    const m = newMock();
    m.get('https://openlibrary.org')
      .intercept({ path: (p) => p.startsWith('/search.json?') && p.includes('q=pragmatic'), method: 'GET' })
      .reply(200, { docs: [{ key: '/works/OL1W', title: 'The Pragmatic Programmer', author_name: ['Andrew Hunt', 'David Thomas'], first_publish_year: 1999 }, { title: 'no key' }] }, json);
    const res = await request(mediaApp(m)).get('/api/media/search').query({ provider: 'openlibrary', q: 'pragmatic' });
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { provider: 'openlibrary', externalId: '/works/OL1W', kind: 'book', title: 'The Pragmatic Programmer', subtitle: 'Andrew Hunt, David Thomas', year: 1999, url: 'https://openlibrary.org/works/OL1W' },
    ]);
  });

  it('maps iTunes podcasts and Jikan anime', async () => {
    const m = newMock();
    m.get('https://itunes.apple.com')
      .intercept({ path: (p) => p.startsWith('/search?') && p.includes('term=corecursive') && p.includes('media=podcast'), method: 'GET' })
      .reply(200, { results: [{ collectionId: 1, collectionName: 'CoRecursive', artistName: 'Adam Gordon Bell', collectionViewUrl: 'https://podcasts.apple.com/x', releaseDate: '2024-01-01T00:00:00Z' }] }, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
    m.get('https://api.jikan.moe')
      .intercept({ path: (p) => p.startsWith('/v4/anime?') && p.includes('q=frieren'), method: 'GET' })
      .reply(200, { data: [{ mal_id: 52991, title: 'Sousou no Frieren', title_english: "Frieren: Beyond Journey's End", episodes: 28, duration: '24 min per ep', year: 2023, url: 'https://myanimelist.net/anime/52991' }] }, json);
    const app = mediaApp(m);
    const pod = await request(app).get('/api/media/search').query({ provider: 'itunes', q: 'corecursive' });
    expect(pod.body.results[0]).toMatchObject({ kind: 'podcast', title: 'CoRecursive', subtitle: 'Adam Gordon Bell', year: 2024 });
    const anime = await request(app).get('/api/media/search').query({ provider: 'jikan', q: 'frieren' });
    expect(anime.body.results[0]).toMatchObject({ kind: 'anime', title: "Frieren: Beyond Journey's End", subtitle: '28 episodes', durationMin: 24 });
  });

  it('maps TheSportsDB teams and upcoming fixtures with UTC kick-off times', async () => {
    const m = newMock();
    const o = m.get('https://www.thesportsdb.com');
    o.intercept({ path: '/api/v1/json/123/searchteams.php?t=Arsenal', method: 'GET' }).reply(200, { teams: [{ idTeam: '133604', strTeam: 'Arsenal', strSport: 'Soccer', strLeague: 'English Premier League' }] }, json);
    o.intercept({ path: '/api/v1/json/123/eventsnext.php?id=133604', method: 'GET' }).reply(200, { events: [{ idEvent: '9', strEvent: 'Arsenal vs Chelsea', strLeague: 'EPL', strTimestamp: '2026-11-05T19:45:00' }] }, json);
    const app = mediaApp(m);
    const teams = await request(app).get('/api/media/search').query({ provider: 'thesportsdb', q: 'Arsenal' });
    expect(teams.body.results).toEqual([{ provider: 'thesportsdb', externalId: '133604', kind: 'sport', title: 'Arsenal', subtitle: 'Soccer · English Premier League' }]);
    const fixtures = await request(app).get('/api/media/search').query({ provider: 'thesportsdb', q: '133604', kind: 'events' });
    expect(fixtures.body.results[0]).toMatchObject({ title: 'Arsenal vs Chelsea', liveAt: '2026-11-05T19:45:00.000Z', durationMin: 120 });
    // The retired key '3' (HTTP 403) must not be used.
    expect(THESPORTSDB_PUBLIC_KEY).toBe('123');
    const bad = await request(app).get('/api/media/search').query({ provider: 'thesportsdb', q: '../x', kind: 'events' });
    expect(bad.body.error.code).toBe('INVALID_INPUT');
  });

  it('requires the user’s own key for TMDb and never logs it', async () => {
    const m = newMock();
    const secret = 'abcdef0123456789abcdef0123456789';
    const lines: string[] = [];
    const app = mediaApp(m, (l) => lines.push(l));
    const missing = await request(app).get('/api/media/search').query({ provider: 'tmdb', q: 'Oppenheimer' });
    expect([missing.status, missing.body.error.code]).toEqual([401, 'PROVIDER_KEY_MISSING']);
    m.get('https://api.themoviedb.org')
      .intercept({ path: (p) => p.startsWith('/3/search/multi?') && p.includes('query=Oppenheimer') && p.includes(`api_key=${secret}`), method: 'GET' })
      .reply(200, { results: [{ id: 872585, media_type: 'movie', title: 'Oppenheimer', release_date: '2023-07-19' }, { id: 1, media_type: 'person', name: 'x' }] }, json);
    const ok = await request(app).get('/api/media/search').query({ provider: 'tmdb', q: 'Oppenheimer' }).set('X-User-Key', secret);
    expect(ok.body.results).toEqual([{ provider: 'tmdb', externalId: 'movie:872585', kind: 'film', title: 'Oppenheimer', year: 2023, url: 'https://www.themoviedb.org/movie/872585' }]);
    for (const l of lines) expect(l).not.toContain(secret);
  });

  it('sends v4 TMDb tokens as a Bearer header', async () => {
    const m = newMock();
    const token = 'eyJhbGciOiJIUzI1NiJ9.e30.sig';
    m.get('https://api.themoviedb.org')
      .intercept({ path: (p) => p.startsWith('/3/search/tv?') && p.includes('query=Severance') && !p.includes('api_key'), method: 'GET', headers: { authorization: `Bearer ${token}` } })
      .reply(200, { results: [{ id: 95396, name: 'Severance', first_air_date: '2022-02-17' }] }, json);
    const res = await request(mediaApp(m)).get('/api/media/search').query({ provider: 'tmdb', q: 'Severance', kind: 'tv' }).set('X-User-Key', token);
    expect(res.body.results[0]).toMatchObject({ kind: 'series', title: 'Severance', year: 2022 });
  });

  it('returns PROVIDER_ERROR for upstream failures and INVALID_INPUT for bad queries', async () => {
    const m = newMock();
    m.get('https://openlibrary.org').intercept({ path: (p) => p.startsWith('/search.json'), method: 'GET' }).reply(500, 'oops', { headers: { 'content-type': 'text/html' } });
    m.get('https://api.jikan.moe').intercept({ path: (p) => p.startsWith('/v4/anime'), method: 'GET' }).reply(200, 'not json', json);
    const app = mediaApp(m);
    const down = await request(app).get('/api/media/search').query({ provider: 'openlibrary', q: 'x' });
    expect([down.status, down.body.error.code, down.body.error.retryable]).toEqual([502, 'PROVIDER_ERROR', true]);
    const garbled = await request(app).get('/api/media/search').query({ provider: 'jikan', q: 'x' });
    expect(garbled.body.error.code).toBe('PROVIDER_ERROR');
    for (const query of [{ provider: 'evil', q: 'x' }, { provider: 'openlibrary' }, { provider: 'openlibrary', q: 'x'.repeat(201) }]) {
      const res = await request(app).get('/api/media/search').query(query);
      expect(res.body.error.code).toBe('INVALID_INPUT');
    }
  });
});

describe('POST /api/ai/chat', () => {
  const body = { provider: 'openai', model: 'gpt-4o-mini', messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Explain a TLB.' }] };
  const aiApp = (m: MockAgent, log: (l: string) => void = quiet, rateLimit: false | { windowMs: number; limit: number; aiLimit: number } = false) =>
    createApp({ log, rateLimit, ai: { dispatcher: m } });
  const sse = (events: unknown[]) => events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('');
  const texts = (raw: string) =>
    raw
      .split('\n\n')
      .filter((b) => b.startsWith('data: {'))
      .map((b) => JSON.parse(b.slice(6)).text as string)
      .join('');

  it('returns AI_KEY_MISSING without a key and INVALID_INPUT for bad bodies', async () => {
    const app = aiApp(newMock());
    const missing = await request(app).post('/api/ai/chat').send(body);
    expect([missing.status, missing.body.error.code]).toEqual([401, 'AI_KEY_MISSING']);
    const bad = await request(app).post('/api/ai/chat').set('X-User-Key', 'sk-x').send({ ...body, model: 'gpt-4o mini; rm -rf' });
    expect(bad.body.error.code).toBe('INVALID_INPUT');
    const badProvider = await request(app).post('/api/ai/chat').set('X-User-Key', 'sk-x').send({ ...body, provider: 'other' });
    expect(badProvider.body.error.code).toBe('INVALID_INPUT');
  });

  it('streams OpenAI deltas as server-sent events and never logs the key', async () => {
    const m = newMock();
    const secret = 'sk-proj-SECRET-abc123';
    m.get('https://api.openai.com')
      .intercept({ path: '/v1/chat/completions', method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: (b) => JSON.parse(b).stream === true })
      .reply(200, sse([{ choices: [{ delta: { content: 'A TLB ' } }] }, { choices: [{ delta: { content: 'caches translations.' } }] }, '[DONE]']), { headers: { 'content-type': 'text/event-stream' } });
    const lines: string[] = [];
    const res = await request(aiApp(m, (l) => lines.push(l))).post('/api/ai/chat').set('X-User-Key', secret).send(body).buffer(true).parse((r, cb) => {
      let d = '';
      r.on('data', (c: Buffer) => (d += c.toString()));
      r.on('end', () => cb(null, d));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(texts(res.body as string)).toBe('A TLB caches translations.');
    expect(res.body as string).toContain('data: [DONE]');
    expect(lines.join('\n')).not.toContain(secret);
    expect(lines.join('\n')).toContain('"path":"/api/ai/chat"');
  });

  it('adapts requests and streams for Anthropic and Gemini', async () => {
    const m = newMock();
    m.get('https://api.anthropic.com')
      .intercept({ path: '/v1/messages', method: 'POST', headers: { 'x-api-key': 'ant-key', 'anthropic-version': '2023-06-01' }, body: (b) => { const j = JSON.parse(b); return j.system === 'Be brief.' && j.messages.length === 1; } })
      .reply(200, sse([{ type: 'message_start' }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: ' there' } }]), { headers: { 'content-type': 'text/event-stream' } });
    m.get('https://generativelanguage.googleapis.com')
      .intercept({ path: '/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse', method: 'POST', headers: { 'x-goog-api-key': 'g-key' }, body: (b) => JSON.parse(b).systemInstruction.parts[0].text === 'Be brief.' })
      .reply(200, sse([{ candidates: [{ content: { parts: [{ text: 'Gem' }, { text: 'ini' }] } }] }]), { headers: { 'content-type': 'text/event-stream' } });
    const app = aiApp(m);
    const collect = (r: request.Test) => r.buffer(true).parse((x, cb) => { let d = ''; x.on('data', (c: Buffer) => (d += c.toString())); x.on('end', () => cb(null, d)); });
    const a = await collect(request(app).post('/api/ai/chat').set('X-User-Key', 'ant-key').send({ ...body, provider: 'anthropic', model: 'claude-3-5-haiku-latest' }));
    expect(texts(a.body as string)).toBe('Hello there');
    const g = await collect(request(app).post('/api/ai/chat').set('X-User-Key', 'g-key').send({ ...body, provider: 'gemini', model: 'gemini-2.0-flash' }));
    expect(texts(g.body as string)).toBe('Gemini');
  });

  it('maps provider HTTP errors to AI_PROVIDER_ERROR without echoing the body', async () => {
    const m = newMock();
    m.get('https://api.openai.com').intercept({ path: '/v1/chat/completions', method: 'POST' }).reply(401, { error: { message: 'Incorrect API key provided: sk-wro***' } }, json);
    const res = await request(aiApp(m)).post('/api/ai/chat').set('X-User-Key', 'sk-wrong').send(body);
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({ code: 'AI_PROVIDER_ERROR', message: 'The AI provider returned HTTP 401. Check the API key in Settings.', retryable: true });
    expect(JSON.stringify(res.body)).not.toContain('sk-wro');
  });

  it('reports a provider error event mid-stream', async () => {
    const m = newMock();
    m.get('https://api.anthropic.com').intercept({ path: '/v1/messages', method: 'POST' }).reply(200, sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Par' } }, { type: 'error', error: { type: 'overloaded_error' } }]), { headers: { 'content-type': 'text/event-stream' } });
    const res = await request(aiApp(m)).post('/api/ai/chat').set('X-User-Key', 'k').send({ ...body, provider: 'anthropic', model: 'claude-x' }).buffer(true).parse((x, cb) => { let d = ''; x.on('data', (c: Buffer) => (d += c.toString())); x.on('end', () => cb(null, d)); });
    expect(res.body as string).toContain('event: error');
    expect(texts(res.body as string)).toBe('Par');
  });

  it('applies the stricter /api/ai rate limit', async () => {
    const app = aiApp(newMock(), quiet, { windowMs: 60_000, limit: 100, aiLimit: 2 });
    for (let i = 0; i < 2; i++) expect((await request(app).post('/api/ai/chat').send(body)).body.error.code).toBe('AI_KEY_MISSING');
    expect((await request(app).post('/api/ai/chat').send(body)).body.error.code).toBe('RATE_LIMITED');
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});
