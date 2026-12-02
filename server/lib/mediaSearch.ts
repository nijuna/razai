/**
 * Leisure metadata search (task 23.1). Fixed provider hosts, fetched through
 * `safeFetch` (SSRF guard, timeout, size cap). Responses are mapped to
 * `RecoveryCandidate` and never stored.
 */
import type { MediaProvider, MediaSearchQuery, RecoveryCandidate } from '../../shared/api.js';
import { ApiFailure } from './errors.js';
import { safeFetch, type SafeFetchOptions } from './safeFetch.js';

export const MAX_RESULTS = 10;
const MAX_JSON_BYTES = 1024 * 1024;
const JSON_TYPES = ['application/json', 'text/javascript', 'text/json'];
/** TheSportsDB's published free test key (not a developer secret). The former key '3' now returns HTTP 403. */
export const THESPORTSDB_PUBLIC_KEY = '123';

type FetchDeps = Pick<SafeFetchOptions, 'lookup' | 'dispatcherFor' | 'timeoutMs'>;
type Json = Record<string, unknown>;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const year = (v: unknown): number | undefined => {
  const n = num(typeof v === 'string' ? v.slice(0, 4) : v);
  return n && n > 1000 && n < 3000 ? Math.trunc(n) : undefined;
};
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Json[]) : []);

async function getJson(url: string, deps: FetchDeps, headers?: Record<string, string>): Promise<Json> {
  let res;
  try {
    res = await safeFetch(url, { maxBytes: MAX_JSON_BYTES, accept: JSON_TYPES, acceptHeader: 'application/json', ...(headers ? { headers } : {}), ...deps });
  } catch (e) {
    if (e instanceof ApiFailure && (e.code === 'FETCH_TIMEOUT' || e.code === 'TOO_LARGE')) throw e;
    if (e instanceof ApiFailure && e.message.includes('HTTP 401')) throw new ApiFailure('PROVIDER_ERROR', 'The provider rejected the API key.');
    throw new ApiFailure('PROVIDER_ERROR');
  }
  try {
    const parsed: unknown = JSON.parse(res.body.toString('utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Json) : {};
  } catch {
    throw new ApiFailure('PROVIDER_ERROR', 'The provider returned an invalid response.');
  }
}

const q = encodeURIComponent;

/** TheSportsDB timestamps are UTC without a zone suffix. */
function sportsDbInstant(e: Json): string | undefined {
  const ts = str(e.strTimestamp);
  if (ts) {
    const d = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`);
    if (Number.isFinite(d)) return new Date(d).toISOString();
  }
  const date = str(e.dateEvent);
  const time = str(e.strTime);
  if (date && time) {
    const d = Date.parse(`${date}T${time.slice(0, 8)}Z`);
    if (Number.isFinite(d)) return new Date(d).toISOString();
  }
  return undefined;
}

export async function searchMedia(query: MediaSearchQuery, userKey: string | undefined, deps: FetchDeps = {}): Promise<RecoveryCandidate[]> {
  const provider: MediaProvider = query.provider;
  const out: RecoveryCandidate[] = [];
  switch (provider) {
    case 'openlibrary': {
      const j = await getJson(`https://openlibrary.org/search.json?q=${q(query.q)}&limit=${MAX_RESULTS}&fields=key,title,author_name,first_publish_year`, deps);
      for (const d of arr(j.docs)) {
        const key = str(d.key);
        const title = str(d.title);
        if (!key || !title) continue;
        const authors = Array.isArray(d.author_name) ? (d.author_name as unknown[]).filter((a): a is string => typeof a === 'string').slice(0, 2).join(', ') : undefined;
        out.push({ provider, externalId: key, kind: 'book', title, ...(authors ? { subtitle: authors } : {}), ...(year(d.first_publish_year) ? { year: year(d.first_publish_year)! } : {}), url: `https://openlibrary.org${key}` });
      }
      break;
    }
    case 'itunes': {
      const j = await getJson(`https://itunes.apple.com/search?term=${q(query.q)}&media=podcast&entity=podcast&limit=${MAX_RESULTS}`, deps);
      for (const r of arr(j.results)) {
        const id = num(r.collectionId);
        const title = str(r.collectionName);
        if (!id || !title) continue;
        out.push({ provider, externalId: String(id), kind: 'podcast', title, ...(str(r.artistName) ? { subtitle: str(r.artistName)! } : {}), ...(year(r.releaseDate) ? { year: year(r.releaseDate)! } : {}), ...(str(r.collectionViewUrl) ? { url: str(r.collectionViewUrl)! } : {}) });
      }
      break;
    }
    case 'jikan': {
      const j = await getJson(`https://api.jikan.moe/v4/anime?q=${q(query.q)}&limit=${MAX_RESULTS}&sfw=true`, deps);
      for (const a of arr(j.data)) {
        const id = num(a.mal_id);
        const title = str(a.title_english) ?? str(a.title);
        if (!id || !title) continue;
        const episodes = num(a.episodes);
        const perEp = /(\d+)\s*min/.exec(str(a.duration) ?? '');
        out.push({
          provider, externalId: String(id), kind: 'anime', title,
          ...(episodes ? { subtitle: `${episodes} episodes` } : {}),
          ...(year(a.year) ? { year: year(a.year)! } : {}),
          ...(perEp ? { durationMin: Number(perEp[1]) } : {}),
          ...(str(a.url) ? { url: str(a.url)! } : {}),
        });
      }
      break;
    }
    case 'thesportsdb': {
      const base = `https://www.thesportsdb.com/api/v1/json/${THESPORTSDB_PUBLIC_KEY}`;
      if (query.kind === 'events') {
        if (!/^\d{1,10}$/.test(query.q)) throw new ApiFailure('INVALID_INPUT', 'Fixtures need a numeric team ID from a team search.');
        const j = await getJson(`${base}/eventsnext.php?id=${q(query.q)}`, deps);
        for (const e of arr(j.events)) {
          const id = str(e.idEvent);
          const title = str(e.strEvent) ?? [str(e.strHomeTeam), str(e.strAwayTeam)].filter(Boolean).join(' vs ');
          if (!id || !title) continue;
          const liveAt = sportsDbInstant(e);
          out.push({ provider, externalId: id, kind: 'sport', title, ...(str(e.strLeague) ? { subtitle: str(e.strLeague)! } : {}), ...(liveAt ? { liveAt } : {}), durationMin: 120 });
        }
      } else {
        const j = await getJson(`${base}/searchteams.php?t=${q(query.q)}`, deps);
        for (const t of arr(j.teams)) {
          const id = str(t.idTeam);
          const title = str(t.strTeam);
          if (!id || !title) continue;
          out.push({ provider, externalId: id, kind: 'sport', title, subtitle: [str(t.strSport), str(t.strLeague)].filter(Boolean).join(' · ') || 'Team' });
        }
      }
      break;
    }
    case 'tmdb': {
      if (!userKey) throw new ApiFailure('PROVIDER_KEY_MISSING');
      const kind = query.kind === 'movie' || query.kind === 'tv' ? query.kind : 'multi';
      // v4 read-access tokens are JWTs (Bearer); v3 keys are sent as a query parameter.
      const bearer = userKey.startsWith('eyJ');
      const url = `https://api.themoviedb.org/3/search/${kind}?query=${q(query.q)}&include_adult=false&page=1${bearer ? '' : `&api_key=${q(userKey)}`}`;
      const j = await getJson(url, deps, bearer ? { authorization: `Bearer ${userKey}` } : undefined);
      for (const r of arr(j.results)) {
        const media = str(r.media_type) ?? kind;
        if (media !== 'movie' && media !== 'tv') continue;
        const id = num(r.id);
        const title = str(r.title) ?? str(r.name);
        if (!id || !title) continue;
        const y = year(r.release_date ?? r.first_air_date);
        out.push({ provider, externalId: `${media}:${id}`, kind: media === 'movie' ? 'film' : 'series', title, ...(y ? { year: y } : {}), url: `https://www.themoviedb.org/${media}/${id}` });
      }
      break;
    }
  }
  return out.slice(0, MAX_RESULTS);
}
