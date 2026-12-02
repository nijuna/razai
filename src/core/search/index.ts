/**
 * Source search (design §5.8, requirements V2.1, V2.2): chunking, BM25 ranking,
 * citations, and the offline "ranked excerpts" answer.
 */
import type { Chunk, Note, SegmentLocator, Source, SourceKind, SourceSegment } from '../types';
import { splitSentences, tokenize, tokenizeDetailed, wordCount } from './tokenize';

export * from './tokenize';
export * from './transcript';

export const BM25_K1 = 1.2;
export const BM25_B = 0.75;

// ---------- Chunking ----------

export interface ChunkOptions {
  minWords?: number;
  maxWords?: number;
}

interface Unit {
  text: string;
  locator: SegmentLocator;
  words: number;
}

/** Page and section locators are citation targets, so a chunk never spans two of them. */
const sameCitation = (a: SegmentLocator, b: SegmentLocator): boolean => {
  if (a.kind === 'time' && b.kind === 'time') return true;
  if (a.kind === 'page' && b.kind === 'page') return a.page === b.page;
  if (a.kind === 'section' && b.kind === 'section') return a.heading === b.heading;
  return false;
};

/**
 * Group one source's segments into ~120–180-word chunks with a one-sentence
 * overlap. Chunks never cross a source boundary, a PDF page, or a section
 * heading (transcript lines may merge); each keeps the locator of its first
 * sentence, so citations point to where the text really is.
 */
export function chunkSegments(segments: readonly SourceSegment[], opts: ChunkOptions = {}): Chunk[] {
  const minWords = opts.minWords ?? 120;
  const maxWords = opts.maxWords ?? 180;
  if (segments.length === 0) return [];
  const sourceId = segments[0]!.sourceId;
  const units: Unit[] = [];
  for (const seg of [...segments].sort((a, b) => a.idx - b.idx)) {
    if (seg.sourceId !== sourceId) throw new Error('chunkSegments: segments from more than one source');
    for (const s of splitSentences(seg.text)) units.push({ text: s, locator: seg.locator, words: wordCount(s) });
  }
  const chunks: Chunk[] = [];
  let i = 0;
  while (i < units.length) {
    let j = i;
    let words = 0;
    while (j < units.length && (j === i || (words + units[j]!.words <= maxWords && sameCitation(units[i]!.locator, units[j]!.locator)))) {
      words += units[j]!.words;
      j++;
      if (words >= minWords) break;
    }
    const text = units
      .slice(i, j)
      .map((u) => u.text)
      .join(' ');
    chunks.push({ id: `${sourceId}:${chunks.length}`, sourceId, text, locator: units[i]!.locator, tokens: tokenize(text) });
    if (j >= units.length) break;
    // One-sentence overlap, unless the chunk is a single sentence or the next unit starts a new page/section.
    i = j - 1 > i && sameCitation(units[j - 1]!.locator, units[j]!.locator) ? j - 1 : j;
  }
  return chunks;
}

/** Split a Markdown note into heading sections for indexing as a `note` source. */
export function noteToSegments(note: Pick<Note, 'id' | 'title' | 'body'>, sourceId: string): SourceSegment[] {
  const out: SourceSegment[] = [];
  let heading = note.title;
  let buf: string[] = [];
  let inFence = false;
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) out.push({ sourceId, idx: out.length, text, locator: { kind: 'section', heading } });
    buf = [];
  };
  for (const line of note.body.split('\n')) {
    if (/^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      heading = h[1]!;
    } else buf.push(line);
  }
  flush();
  return out;
}

// ---------- BM25 ----------

interface IndexedDoc {
  chunk: Chunk;
  len: number;
  tf: Map<string, number>;
}

export interface Bm25Index {
  docs: IndexedDoc[];
  df: Map<string, number>;
  avgdl: number;
}

export function buildIndex(chunks: readonly Chunk[]): Bm25Index {
  const docs: IndexedDoc[] = [];
  const df = new Map<string, number>();
  let total = 0;
  for (const chunk of [...chunks].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const tf = new Map<string, number>();
    for (const t of chunk.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    docs.push({ chunk, len: chunk.tokens.length, tf });
    total += chunk.tokens.length;
  }
  return { docs, df, avgdl: docs.length ? total / docs.length : 0 };
}

export function idf(index: Bm25Index, term: string): number {
  const N = index.docs.length;
  const n = index.df.get(term) ?? 0;
  return Math.log(1 + (N - n + 0.5) / (n + 0.5));
}

export interface SearchHit {
  chunk: Chunk;
  score: number;
  matchedTerms: string[];
}

export function search(
  index: Bm25Index,
  query: string,
  opts: { k?: number; sourceIds?: readonly string[] } = {},
): SearchHit[] {
  const k = opts.k ?? 5;
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || index.docs.length === 0) return [];
  const scope = opts.sourceIds ? new Set(opts.sourceIds) : null;
  const hits: SearchHit[] = [];
  for (const d of index.docs) {
    if (scope && !scope.has(d.chunk.sourceId)) continue;
    let score = 0;
    const matched: string[] = [];
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      matched.push(t);
      const norm = BM25_K1 * (1 - BM25_B + BM25_B * (d.len / (index.avgdl || 1)));
      score += idf(index, t) * ((f * (BM25_K1 + 1)) / (f + norm));
    }
    if (score > 0) hits.push({ chunk: d.chunk, score, matchedTerms: matched });
  }
  return hits.sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : 1)).slice(0, k);
}

// ---------- Citations and excerpts ----------

export function formatTimestamp(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

const KIND_LABEL: Record<SourceKind, string> = { youtube: 'YouTube', pdf: 'PDF', web: 'Web', note: 'Note' };

/** `[YouTube 14:22]`, `[PDF p.3]`, `[[Note Title]]`, `[Web §Heading]` (design §5.8, D7). */
export function formatCitation(source: Pick<Source, 'kind' | 'title'>, locator: SegmentLocator): string {
  if (source.kind === 'note') return `[[${source.title}]]`;
  const label = KIND_LABEL[source.kind];
  switch (locator.kind) {
    case 'time':
      return `[${label} ${formatTimestamp(locator.startSec)}]`;
    case 'page':
      return `[${label} p.${locator.page}]`;
    case 'section':
      return locator.heading ? `[${label} §${locator.heading}]` : `[${label}]`;
  }
}

/** A window of about `maxWords` words around the densest run of matched terms. */
export function excerpt(text: string, matchedStems: readonly string[], maxWords = 55): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  const wanted = new Set(matchedStems);
  const hit = words.map((w) => tokenize(w).some((t) => wanted.has(t)));
  let best = 0;
  let bestCount = -1;
  for (let i = 0; i + maxWords <= words.length; i++) {
    let c = 0;
    for (let j = i; j < i + maxWords; j++) if (hit[j]) c++;
    if (c > bestCount) {
      best = i;
      bestCount = c;
    }
  }
  return `${best > 0 ? '… ' : ''}${words.slice(best, best + maxWords).join(' ')}${best + maxWords < words.length ? ' …' : ''}`;
}

export interface RankedExcerpt {
  chunkId: string;
  sourceId: string;
  locator: SegmentLocator;
  citation: string;
  text: string;
  score: number;
  matchedTerms: string[];
}

/**
 * A chunk can merge several transcript lines. Cite the segment inside the
 * chunk that matches the most query terms (earliest on ties), so a timestamp
 * points at the passage itself rather than the start of the chunk.
 */
export function refineLocator(chunk: Chunk, segments: readonly SourceSegment[] | undefined, matched: readonly string[]): SegmentLocator {
  if (!segments?.length || matched.length === 0) return chunk.locator;
  const wanted = new Set(matched);
  const start = segments.findIndex((seg) => JSON.stringify(seg.locator) === JSON.stringify(chunk.locator));
  if (start === -1) return chunk.locator;
  let best = chunk.locator;
  let bestScore = 0;
  for (let i = start; i < segments.length; i++) {
    const seg = segments[i]!;
    const head = seg.text.trim().slice(0, 40);
    if (i > start && !chunk.text.includes(head)) break;
    const score = new Set(tokenize(seg.text).filter((t) => wanted.has(t))).size;
    if (score > bestScore) {
      best = seg.locator;
      bestScore = score;
    }
  }
  return best;
}

/** Zero-key Notebook Chat answer: the top `k` chunks as cited excerpts. */
export function rankedExcerpts(
  index: Bm25Index,
  query: string,
  sources: ReadonlyMap<string, Pick<Source, 'kind' | 'title'>>,
  opts: { k?: number; sourceIds?: readonly string[]; segments?: ReadonlyMap<string, readonly SourceSegment[]> } = {},
): RankedExcerpt[] {
  return search(index, query, { k: opts.k ?? 3, sourceIds: opts.sourceIds }).flatMap((h) => {
    const s = sources.get(h.chunk.sourceId);
    if (!s) return [];
    const locator = refineLocator(h.chunk, opts.segments?.get(h.chunk.sourceId), h.matchedTerms);
    return [
      {
        chunkId: h.chunk.id,
        sourceId: h.chunk.sourceId,
        locator,
        citation: formatCitation(s, locator),
        text: excerpt(h.chunk.text, h.matchedTerms),
        score: h.score,
        matchedTerms: h.matchedTerms,
      },
    ];
  });
}

/** Query tokens, exposed for highlighting matched words in the UI. */
export const queryStems = (query: string): string[] => [...new Set(tokenizeDetailed(query).map((t) => t.stem))];
export * from './markdownText';
