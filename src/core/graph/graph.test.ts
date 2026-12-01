import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Assessment, ConceptGapSignal, Note, Source, SyllabusTopic } from '../types';
import { buildConceptGraph, decayedSignal, detectConceptGaps, nodeId } from './index';

const T = '2026-10-26T00:00:00.000Z';
const NOW = '2026-10-26T09:00:00.000Z';
const topic = (id: string, title: string, extra: Partial<SyllabusTopic> = {}): SyllabusTopic => ({
  id, courseId: 'c1', title, order: 1, covered: false, keywords: [], createdAt: T, updatedAt: T, ...extra,
});
const note = (id: string, title: string, body = '', extra: Partial<Note> = {}): Note => ({ id, title, body, topicIds: [], createdAt: T, updatedAt: T, ...extra });
const source = (id: string, title: string, extra: Partial<Source> = {}): Source => ({
  id, kind: 'pdf', title, topicIds: [], status: 'ready', createdAt: T, updatedAt: T, ...extra,
});
const signal = (topicId: string, strength: number, at = NOW): ConceptGapSignal => ({ topicId, kind: 'blurt_miss', strength, at });

const topics = [
  topic('t-bst', 'Binary Search Trees'),
  topic('t-hash', 'Hash Tables', { keywords: ['load factor'] }),
  topic('t-heap', 'Heaps'),
  topic('t-covered', 'Recursion', { covered: true }),
];
const notes = [
  note('n-bst', 'Binary Search Trees', 'See [[Tree Traversals]].', { topicIds: ['t-bst'] }),
  note('n-trav', 'Tree Traversals', '## Inorder\nVisits keys in order.'),
  note('n-misc', 'Exam prep', '## Load factor\nResize at 0.75.'),
];
const sources = [source('s-vm', 'Virtual Memory'), source('s-bad', 'Heaps lecture', { status: 'error' })];

describe('core/graph buildConceptGraph', () => {
  const g = buildConceptGraph({ notes, sources, topics });

  it('creates nodes for notes, ready sources, and topics', () => {
    expect(g.nodes.map((n) => n.id)).toEqual(
      ['note:n-bst', 'note:n-misc', 'note:n-trav', 'source:s-vm', 'topic:t-bst', 'topic:t-covered', 'topic:t-hash', 'topic:t-heap'],
    );
  });

  it('links wikilinks, tagged topics, and keyword matches in headings', () => {
    const kinds = Object.fromEntries(g.edges.map((e) => [`${e.from}->${e.to}`, e.kind]));
    expect(kinds['note:n-bst->note:n-trav']).toBe('wikilink');
    expect(kinds['note:n-bst->topic:t-bst']).toBe('tagged'); // explicit tag wins over the title keyword match
    expect(kinds['note:n-misc->topic:t-hash']).toBe('keyword');
    expect(g.edges.some((e) => e.to === 'topic:t-heap')).toBe(false); // the failed source does not count
  });

  it('P-36: output is deterministic and sorted', () => {
    const shuffled = buildConceptGraph({ notes: [...notes].reverse(), sources: [...sources].reverse(), topics: [...topics].reverse() });
    expect(shuffled).toEqual(g);
    expect([...g.edges.map((e) => e.id)].sort()).toEqual(g.edges.map((e) => e.id));
  });
});

describe('core/graph detectConceptGaps', () => {
  const graph = buildConceptGraph({ notes, sources, topics });

  it('P-34: a topic with a linked note and no signals is not a gap', () => {
    const gaps = detectConceptGaps({ topics, graph, gapSignals: [], now: NOW });
    expect(gaps.map((g) => g.topicId)).toEqual(['t-heap']); // unlinked and uncovered
    expect(gaps[0]!.reasons).toContain('No linked note or source');
  });

  it('flags a linked topic once decayed signal strength reaches 1.0', () => {
    expect(detectConceptGaps({ topics, graph, gapSignals: [signal('t-bst', 0.6)], now: NOW }).some((g) => g.topicId === 't-bst')).toBe(false);
    const gaps = detectConceptGaps({ topics, graph, gapSignals: [signal('t-bst', 0.6), signal('t-bst', 0.5)], now: NOW });
    expect(gaps.find((g) => g.topicId === 't-bst')?.signal).toBeCloseTo(1.1, 9);
  });

  it('P-35: signals decay below the threshold after enough time', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.01, max: 1, noNaN: true }), { minLength: 1, maxLength: 10 }), (strengths) => {
        const sigs = strengths.map((s) => signal('t-bst', s, NOW));
        const total = strengths.reduce((a, b) => a + b, 0);
        // After k half-lives the strength is total / 2^k; choose k so it drops below 1.
        const halfLives = Math.ceil(Math.log2(total + 1)) + 1;
        const later = new Date(Date.parse(NOW) + halfLives * 14 * 86_400_000).toISOString();
        expect(decayedSignal(sigs, later)).toBeLessThan(1);
        expect(detectConceptGaps({ topics, graph, gapSignals: sigs, now: later }).some((g) => g.topicId === 't-bst')).toBe(false);
      }),
    );
    expect(decayedSignal([signal('x', 1, NOW)], new Date(Date.parse(NOW) + 14 * 86_400_000).toISOString())).toBeCloseTo(0.5, 9);
  });

  it('raises severity for unlinked topics and assessments due within 14 days', () => {
    const exam: Assessment = {
      id: 'a1', courseId: 'c1', title: 'Midterm', category: 'Exams', weightPct: 30, dueAt: '2026-10-29T10:00:00.000Z',
      topicIds: ['t-heap'], createdAt: T, updatedAt: T,
    };
    const gaps = detectConceptGaps({ topics, graph, gapSignals: [signal('t-bst', 1.2)], assessments: [exam], now: NOW });
    expect(gaps.map((g) => g.topicId)).toEqual(['t-heap', 't-bst']);
    expect(gaps[0]).toMatchObject({ severity: 2, unlinked: true, dueSoonAssessmentId: 'a1' });
    expect(gaps[1]!.severity).toBeCloseTo(1.2, 9);
    expect(nodeId('topic', 'x')).toBe('topic:x');
  });
});
