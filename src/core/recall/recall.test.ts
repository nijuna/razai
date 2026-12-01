import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { SyllabusTopic } from '../types';
import { buildBriefing, buildDialogue, checkExplanation, diffRecall, extractKeyTerms, levenshtein, missesToGapSignals, termRanges } from './index';

const T = '2026-01-01T00:00:00.000Z';
const topic = (id: string, title: string, keywords: string[] = []): SyllabusTopic => ({ id, courseId: 'c', title, order: 1, covered: false, keywords, createdAt: T, updatedAt: T });

const SOURCE = [
  'A binary search tree stores keys so that every key in the left subtree is smaller than the node.',
  'Search in a binary search tree follows a single path from the root.',
  'Insertion attaches the new key as a leaf where an unsuccessful search ended.',
  'Deletion of a node with two children uses the successor, the minimum key in the right subtree.',
  'Self-balancing AVL trees store a balance factor and use rotations to keep the height logarithmic.',
  'Rotations restore the balance factor after insertion or deletion.',
].join(' ');
const TOPICS = [topic('t-bst', 'Binary Search Trees', ['successor']), topic('t-avl', 'AVL Trees and Rotations', ['rotation', 'balance factor'])];

describe('core/recall extractKeyTerms', () => {
  it('ranks domain terms, bigrams, and syllabus topics above filler', () => {
    const terms = extractKeyTerms(SOURCE, { topics: TOPICS });
    const labels = terms.map((t) => t.label);
    const stems = terms.map((t) => t.stems.join(' '));
    expect(stems).toEqual(expect.arrayContaining(['binary search tree', 'balance factor', 'successor']));
    expect(terms.length).toBeLessThanOrEqual(20);
    expect(terms.find((t) => t.label === 'balance factor')?.topicIds).toEqual(['t-avl']);
    expect(labels).not.toContain('the');
  });

  it('is deterministic', () => {
    expect(extractKeyTerms(SOURCE, { topics: TOPICS })).toEqual(extractKeyTerms(SOURCE, { topics: TOPICS }));
  });
});

describe('core/recall diffRecall', () => {
  const terms = extractKeyTerms(SOURCE, { topics: TOPICS });

  it('P-30: recalling the source text verbatim scores 1', () => {
    const r = diffRecall(terms, SOURCE);
    expect(r.missed).toEqual([]);
    expect(r.score).toBe(1);
  });

  it('P-30 (property): any text recalled verbatim scores 1', () => {
    const words = ['matrix', 'eigenvalue', 'vector', 'basis', 'kernel', 'rank', 'span', 'determinant', 'orthogonal', 'projection'];
    fc.assert(
      fc.property(fc.array(fc.array(fc.constantFrom(...words), { minLength: 3, maxLength: 12 }), { minLength: 1, maxLength: 8 }), (sents) => {
        const text = sents.map((s) => `${s.join(' ')}.`).join(' ');
        expect(diffRecall(extractKeyTerms(text), text).score).toBe(1);
      }),
    );
  });

  it('P-31: an empty recall scores 0 with every term missed', () => {
    const r = diffRecall(terms, '');
    expect(r.score).toBe(0);
    expect(r.remembered).toEqual([]);
    expect(r.missed).toHaveLength(terms.length);
  });

  it('P-32: a one-character typo in a long term still counts', () => {
    const t = [{ label: 'rotation', stems: ['rotation'], weight: 1, topicIds: [] }];
    expect(diffRecall(t, 'rotaton').score).toBe(1);
    expect(diffRecall(t, 'rotatn').score).toBe(0); // two edits
    const short = [{ label: 'heap', stems: ['heap'], weight: 1, topicIds: [] }];
    expect(diffRecall(short, 'heep').score).toBe(0); // fuzzy matching needs 6+ characters
  });

  it('P-33: the result is independent of word order in the recall', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(SOURCE.split(' '), { minLength: 0 }), (words) => {
        const a = diffRecall(terms, words.join(' '));
        const b = diffRecall(terms, [...words].reverse().join(' '));
        expect(a.score).toBeCloseTo(b.score, 12);
        expect(a.missed.map((t) => t.label).sort()).toEqual(b.missed.map((t) => t.label).sort());
      }),
    );
  });

  it('computes edit distance with an early exit', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('abc', 'abc')).toBe(0);
    expect(levenshtein('abcdef', 'x', 1)).toBe(2);
  });
});

describe('core/recall missesToGapSignals', () => {
  it('maps missed terms to topics with capped, summed strength', () => {
    const terms = extractKeyTerms(SOURCE, { topics: TOPICS });
    const recall = 'A binary search tree keeps smaller keys on the left. Search follows one path. Delete uses the successor.';
    const { missed } = diffRecall(terms, recall);
    const signals = missesToGapSignals(missed, TOPICS, T);
    const avl = signals.find((s) => s.topicId === 't-avl');
    expect(avl).toBeDefined();
    expect(avl!.strength).toBeGreaterThan(0);
    expect(avl!.strength).toBeLessThanOrEqual(1);
    expect(signals.every((s) => s.kind === 'blurt_miss' && s.at === T)).toBe(true);
    expect(missesToGapSignals([], TOPICS, T)).toEqual([]);
  });

  it('finds term ranges for highlighting', () => {
    const terms = [{ label: 'binary search tree', stems: ['binary', 'search', 'tree'], weight: 1, topicIds: [] }];
    const text = 'A Binary Search Tree, again.';
    const r = termRanges(text, terms);
    expect(r.map((x) => text.slice(x.start, x.end))).toEqual(['Binary Search Tree']);
  });
});

describe('core/recall Feynman check', () => {
  const terms = extractKeyTerms(SOURCE, { topics: TOPICS });

  it('flags undefined jargon, long sentences, and missing terms', () => {
    const text =
      'An AVL tree uses rotations and a balance factor to stay logarithmic in height whenever insertion or deletion happens anywhere inside the structure of the whole data structure at any time.';
    const r = checkExplanation(text, terms);
    expect(r.undefinedJargon).toContain('balance factor');
    expect(r.longSentences).toHaveLength(1);
    expect(r.warnings.some((w) => w.startsWith('Average sentence length'))).toBe(true);
    expect(r.missingTerms).toContain('successor');
  });

  it('accepts a term that is defined right after it is used', () => {
    const r = checkExplanation('The balance factor, which means the height difference of the two sides, stays small.', terms);
    expect(r.undefinedJargon).not.toContain('balance factor');
  });
});

describe('core/recall audio scripts', () => {
  const terms = extractKeyTerms(SOURCE, { topics: TOPICS });

  it('builds a briefing from key terms and source sentences', () => {
    const lines = buildBriefing('Binary Search Trees', [SOURCE], terms);
    expect(lines[0]).toEqual({ speaker: 'Narrator', text: 'This is a study briefing on Binary Search Trees.' });
    expect(lines[1]!.text).toMatch(/^The key terms are /);
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.every((l) => l.speaker === 'Narrator')).toBe(true);
  });

  it('builds a two-voice dialogue that alternates speakers', () => {
    const lines = buildDialogue('Binary Search Trees', [SOURCE], terms);
    for (let i = 1; i < lines.length; i++) expect(lines[i]!.speaker).not.toBe(lines[i - 1]!.speaker);
    expect(lines.filter((l) => l.speaker === 'Student' && l.text.startsWith('What should I know')).length).toBeGreaterThan(0);
  });

  it('handles an empty source', () => {
    expect(buildBriefing('Empty', [], [])).toEqual([{ speaker: 'Narrator', text: 'This is a study briefing on Empty.' }]);
  });
});
