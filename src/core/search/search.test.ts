import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Chunk, SourceSegment } from '../types';
import {
  buildIndex,
  chunkSegments,
  excerpt,
  formatCitation,
  formatTimestamp,
  noteToSegments,
  parseTranscriptText,
  rankedExcerpts,
  search,
  splitSentences,
  stem,
  tokenize,
  wordCount,
} from './index';

const chunk = (id: string, sourceId: string, text: string): Chunk => ({
  id,
  sourceId,
  text,
  locator: { kind: 'section', heading: '' },
  tokens: tokenize(text),
});

describe('core/search tokenizer', () => {
  it('stems related forms to the same token', () => {
    expect(['trees', 'tree'].map(stem)).toEqual(['tree', 'tree']);
    expect(['searching', 'searched', 'search'].map(stem)).toEqual(['search', 'search', 'search']);
    expect(['studies', 'study'].map(stem)).toEqual(['study', 'study']);
    expect(['boxes', 'classes', 'queues'].map(stem)).toEqual(['box', 'class', 'queue']);
    expect(stem('running')).toBe('run');
    expect(stem('analysis')).toBe('analysis');
  });

  it('drops stopwords and keeps KaTeX spans whole', () => {
    expect(tokenize('The load factor is $\\alpha = n/m$ in a hash table')).toEqual(['load', 'factor', '$\\alpha=n/m$', 'hash', 'table']);
  });

  it('splits sentences and counts words', () => {
    expect(splitSentences('One here. Two there! Three? four')).toEqual(['One here.', 'Two there!', 'Three? four']);
    expect(wordCount('  a b  c ')).toBe(3);
  });
});

describe('core/search chunking', () => {
  const seg = (idx: number, text: string, startSec = idx * 60): SourceSegment => ({ sourceId: 's1', idx, text, locator: { kind: 'time', startSec } });
  const sentence = (n: number) => `Sentence ${n} has exactly eight words in it.`;

  it('builds 120–180 word chunks with one sentence of overlap and first-segment locators', () => {
    const segs = Array.from({ length: 10 }, (_, i) => seg(i, Array.from({ length: 5 }, (_, k) => sentence(i * 5 + k)).join(' ')));
    const chunks = chunkSegments(segs);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks.slice(0, -1)) {
      const w = wordCount(c.text);
      expect(w).toBeGreaterThanOrEqual(120);
      expect(w).toBeLessThanOrEqual(180);
    }
    for (let i = 1; i < chunks.length; i++) {
      const prevLast = splitSentences(chunks[i - 1]!.text).at(-1)!;
      expect(chunks[i]!.text.startsWith(prevLast)).toBe(true);
    }
    expect(chunks[0]!.locator).toEqual({ kind: 'time', startSec: 0 });
    expect(chunks.map((c) => c.id)).toEqual(chunks.map((_, i) => `s1:${i}`));
  });

  it('does not merge across PDF pages or section headings, so citations stay exact', () => {
    const page = (idx: number, page: number, text: string): SourceSegment => ({ sourceId: 's1', idx, text, locator: { kind: 'page', page } });
    const chunks = chunkSegments([page(0, 1, 'Page one text.'), page(1, 2, 'Page two text.'), page(2, 3, 'Page three text.')]);
    expect(chunks.map((c) => [c.text, c.locator])).toEqual([
      ['Page one text.', { kind: 'page', page: 1 }],
      ['Page two text.', { kind: 'page', page: 2 }],
      ['Page three text.', { kind: 'page', page: 3 }],
    ]);
  });

  it('never mixes sources and handles empty input', () => {
    expect(chunkSegments([])).toEqual([]);
    expect(() => chunkSegments([seg(0, 'a'), { ...seg(1, 'b'), sourceId: 's2' }])).toThrow();
  });

  it('always terminates and covers every sentence', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 300 }), { minLength: 1, maxLength: 20 }), (lengths) => {
        const segs = lengths.map((n, i) => seg(i, `${Array.from({ length: n }, () => 'word').join(' ')}.`));
        const chunks = chunkSegments(segs);
        const all = chunks.map((c) => c.text).join(' ');
        expect(wordCount(all)).toBeGreaterThanOrEqual(lengths.reduce((a, b) => a + b, 0));
      }),
    );
  });

  it('splits notes into heading sections, ignoring headings inside code', () => {
    const segs = noteToSegments({ id: 'n', title: 'Hash Tables', body: 'Intro text.\n\n## Collisions\nChaining.\n```\n# not a heading\n```\n## Resizing\nDouble it.' }, 'src');
    expect(segs.map((s) => s.locator)).toEqual([
      { kind: 'section', heading: 'Hash Tables' },
      { kind: 'section', heading: 'Collisions' },
      { kind: 'section', heading: 'Resizing' },
    ]);
    expect(segs[1]!.text).toContain('# not a heading');
  });
});

describe('core/search BM25', () => {
  const docs = [
    chunk('a', 's1', 'A binary search tree keeps keys ordered so search is fast.'),
    chunk('b', 's1', 'Hash tables use a hash function and resolve collisions by chaining.'),
    chunk('c', 's2', 'Eigenvalues are roots of the characteristic polynomial.'),
    chunk('d', 's2', 'The successor in a binary search tree is the minimum of the right subtree.'),
  ];
  const index = buildIndex(docs);

  it('P-26: a document containing the query term ranks above one that does not', () => {
    const arbDocs = fc.array(fc.array(fc.constantFrom('tree', 'hash', 'graph', 'matrix', 'proof', 'cache', 'stack'), { minLength: 1, maxLength: 12 }), {
      minLength: 2,
      maxLength: 12,
    });
    fc.assert(
      fc.property(arbDocs, fc.constantFrom('tree', 'hash', 'graph', 'matrix', 'proof', 'cache', 'stack'), (words, term) => {
        const chunks = words.map((w, i) => chunk(`d${i}`, 's', w.join(' ')));
        const hits = search(buildIndex(chunks), term, { k: 100 });
        const hitIds = new Set(hits.map((h) => h.chunk.id));
        chunks.forEach((c, i) => {
          expect(hitIds.has(c.id)).toBe(words[i]!.includes(term));
        });
      }),
    );
  });

  it('ranks by relevance and breaks ties deterministically', () => {
    const hits = search(index, 'binary search tree successor');
    expect(hits[0]!.chunk.id).toBe('d');
    expect(hits.map((h) => h.chunk.id)).toEqual(['d', 'a']);
  });

  it('P-27: results are scoped to sourceIds when given', () => {
    expect(search(index, 'binary search tree', { sourceIds: ['s1'] }).map((h) => h.chunk.id)).toEqual(['a']);
    expect(search(index, 'hash', { sourceIds: ['s2'] })).toEqual([]);
  });

  it('P-28: an empty query or empty index returns [] without error', () => {
    expect(search(index, '')).toEqual([]);
    expect(search(index, 'the of and')).toEqual([]);
    expect(search(buildIndex([]), 'tree')).toEqual([]);
  });

  it('returns cited, ranked excerpts for the offline answer', () => {
    const sources = new Map([
      ['s1', { kind: 'pdf' as const, title: 'Notes' }],
      ['s2', { kind: 'youtube' as const, title: 'Lecture' }],
    ]);
    const r = rankedExcerpts(index, 'search tree', sources);
    expect(r.map((x) => x.sourceId)).toEqual(['s1', 's2']);
    expect(r.map((x) => x.citation)).toEqual(['[PDF]', '[YouTube]']);
  });
});

describe('core/search refineLocator', () => {
  it('cites the matching transcript line inside a multi-line chunk', () => {
    const segs: SourceSegment[] = [
      { sourceId: 's', idx: 0, text: 'Welcome to the lecture on trees.', locator: { kind: 'time', startSec: 0 } },
      { sourceId: 's', idx: 1, text: 'Insertion attaches a new leaf.', locator: { kind: 'time', startSec: 60 } },
      { sourceId: 's', idx: 2, text: 'Deletion uses the successor of the node.', locator: { kind: 'time', startSec: 125 } },
    ];
    const [c] = chunkSegments(segs);
    const index = buildIndex([c!]);
    const sources = new Map([['s', { kind: 'youtube' as const, title: 'L' }]]);
    expect(rankedExcerpts(index, 'successor', sources)[0]!.citation).toBe('[YouTube 0:00]');
    expect(rankedExcerpts(index, 'successor', sources, { segments: new Map([['s', segs]]) })[0]!.citation).toBe('[YouTube 2:05]');
  });
});

describe('core/search citations', () => {
  it('P-29: formats YouTube timestamps', () => {
    expect(formatCitation({ kind: 'youtube', title: 'L7' }, { kind: 'time', startSec: 862 })).toBe('[YouTube 14:22]');
    expect(formatCitation({ kind: 'youtube', title: 'L7' }, { kind: 'time', startSec: 3725 })).toBe('[YouTube 1:02:05]');
    expect(formatTimestamp(0)).toBe('0:00');
  });

  it('formats PDF, note, and web citations', () => {
    expect(formatCitation({ kind: 'pdf', title: 'VM' }, { kind: 'page', page: 3 })).toBe('[PDF p.3]');
    expect(formatCitation({ kind: 'note', title: 'Hash Tables' }, { kind: 'section', heading: 'Resizing' })).toBe('[[Hash Tables]]');
    expect(formatCitation({ kind: 'web', title: 'Pigeonhole' }, { kind: 'section', heading: 'Statement' })).toBe('[Web §Statement]');
  });

  it('builds an excerpt window around matched terms', () => {
    const text = `${'filler '.repeat(100)}the successor is the minimum of the right subtree ${'filler '.repeat(100)}`;
    const e = excerpt(text, tokenize('successor subtree'), 20);
    expect(e).toContain('successor');
    expect(e.startsWith('… ')).toBe(true);
    expect(wordCount(e.replace(/…/g, ''))).toBe(20);
  });
});

describe('core/search parseTranscriptText', () => {
  it('parses inline and line-before timestamps', () => {
    expect(parseTranscriptText('0:00 Welcome back.\n[01:05] Today: trees\ncontinued here\n1:02:03 - End')).toEqual({
      timed: true,
      segments: [
        { startSec: 0, text: 'Welcome back.' },
        { startSec: 65, text: 'Today: trees continued here' },
        { startSec: 3723, text: 'End' },
      ],
    });
    expect(parseTranscriptText('0:00\nIntro line\n0:12\nSecond line').segments).toEqual([
      { startSec: 0, text: 'Intro line' },
      { startSec: 12, text: 'Second line' },
    ]);
  });

  it('falls back to paragraphs without inventing timestamps', () => {
    expect(parseTranscriptText('First paragraph\nwraps.\n\nSecond one.')).toEqual({
      timed: false,
      segments: [{ text: 'First paragraph wraps.' }, { text: 'Second one.' }],
    });
  });
});
