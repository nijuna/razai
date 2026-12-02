/** Targeted tests for core functions and branches not reached by the module suites (Task 27.1). */
import { describe, expect, it } from 'vitest';
import type { Block, Card, ConceptGapSignal, Note, RecoveryItem, Settings, SyllabusTopic, Task } from './types';
import { proposalFromMoves, socraticFromCards } from './ai';
import { dueCards, newCardState } from './fsrs';
import { buildConceptGraph, detectConceptGaps } from './graph';
import { checkExplanation, termRanges } from './recall';
import { applyEffects, followOnEvents, normaliseSnapshot, undoFor, type Snapshot } from './rules/effects';
import { cascade, effectsFromRebalance } from './rules';
import { isStopword, queryStems } from './search';
import { isValidTimeZone, minutesBetween } from './time';

const T = '2026-01-01T00:00:00.000Z';
const NOW = '2026-10-26T09:00:00.000Z';

const card = (id: string, due: string, extra: Partial<Card> = {}): Card => ({
  id, noteId: 'n', kind: 'basic', front: `Q ${id}`, back: `A ${id}`, fsrs: { ...newCardState(NOW), due }, topicIds: [], createdAt: T, updatedAt: T, ...extra,
});

describe('core/ai deterministic helpers', () => {
  it('socraticFromCards asks about the weakest topics first, then by lapses', () => {
    const cards = [
      card('a', NOW, { topicIds: ['t1'] }),
      card('b', NOW, { topicIds: ['t2'], kind: 'cloze', front: 'A [...] is acyclic.', back: 'tree' }),
      card('c', NOW, { topicIds: ['t1'], fsrs: { ...newCardState(NOW), lapses: 3 } }),
    ];
    const items = socraticFromCards(cards, new Map([['t2', 1.5], ['t1', 0.2]]), 2);
    expect(items.map((i) => i.cardId)).toEqual(['b', 'c']);
    expect(items[0]!.question).toBe('Complete the statement: A [...] is acyclic.');
    expect(items[1]).toMatchObject({ question: 'Q c', answer: 'A c', topicIds: ['t1'] });
  });

  it('proposalFromMoves turns rebalancer moves into a schedule proposal', () => {
    const p = proposalFromMoves([{ blockId: 'b1', to: { start: NOW, end: '2026-10-26T10:00:00.000Z' } }], 'Move 1');
    expect(p).toEqual({ summary: 'Move 1', changes: [{ action: 'move', blockId: 'b1', start: NOW, end: '2026-10-26T10:00:00.000Z', reason: 'Rebalanced by earliest deadline first.' }] });
  });
});

describe('core small helpers', () => {
  it('orders several due cards by due date, then ID', () => {
    const cards = [card('z', '2026-10-25T00:00:00.000Z'), card('a', '2026-10-24T00:00:00.000Z'), card('b', '2026-10-25T00:00:00.000Z'), card('later', '2026-12-01T00:00:00.000Z')];
    expect(dueCards(cards, NOW).map((c) => c.id)).toEqual(['a', 'b', 'z']);
  });

  it('search, tokenizer, and time utilities', () => {
    expect(queryStems('Searching the trees and searched tree')).toEqual(['search', 'tree']);
    expect(isStopword('The')).toBe(true);
    expect(isStopword('heap')).toBe(false);
    expect(minutesBetween(0, 90 * 60_000)).toBe(90);
    expect(isValidTimeZone('Asia/Karachi')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });

  it('termRanges prefers the longest matching term', () => {
    const terms = [
      { label: 'tree', stems: ['tree'], weight: 1, topicIds: [] },
      { label: 'binary search tree', stems: ['binary', 'search', 'tree'], weight: 2, topicIds: [] },
    ];
    expect(termRanges('A binary search tree is a tree.', terms).map((r) => r.term.label)).toEqual(['binary search tree', 'tree']);
  });

  it('Feynman check flags very long words that are not source terms', () => {
    expect(checkExplanation('Counterintuitively, characterisation matters.', []).longWords).toEqual(['counterintuitively', 'characterisation']);
  });

  it('Concept Gaps cite the earliest of several assessments due soon', () => {
    const topic: SyllabusTopic = { id: 't', courseId: 'c', title: 'Heaps', order: 1, covered: false, keywords: [], createdAt: T, updatedAt: T };
    const a = (id: string, dueAt: string) => ({ id, courseId: 'c', title: id, category: 'Exams', weightPct: 10, dueAt, topicIds: ['t'], createdAt: T, updatedAt: T });
    const gaps = detectConceptGaps({ topics: [topic], graph: buildConceptGraph({ notes: [], sources: [], topics: [topic] }), gapSignals: [], assessments: [a('late', '2026-11-05T00:00:00.000Z'), a('early', '2026-10-28T00:00:00.000Z')], now: NOW });
    expect(gaps[0]!.dueSoonAssessmentId).toBe('early');
  });
});

describe('core/rules effects and rules edge paths', () => {
  const settings: Settings = { id: 'settings', timeZone: 'UTC', capacityMinByWeekday: [0, 360, 360, 360, 360, 360, 0], workingHours: { startMin: 480, endMin: 1320 }, focusPreset: '25/5', interleave: false };
  const block = (id: string, start: string, end: string, extra: Partial<Block> = {}): Block => ({ id, kind: 'study', start, end, pinned: false, origin: 'user', createdAt: T, updatedAt: T, ...extra });
  const note: Note = { id: 'n1', title: 'N', body: 'x', topicIds: [], createdAt: T, updatedAt: T };
  const base = (extra: Partial<Snapshot> = {}): Snapshot => ({
    now: NOW, timeZone: 'UTC', settings, courses: [], topics: [], assessments: [], tasks: [], blocks: [], notes: [note], cards: [], recovery: [],
    focusSessions: [], breaks: [], capacity: [], gapSignals: [], blurts: [], assistant: [], ...extra,
  });

  it('undoes note creation, edits, and deletion', () => {
    const s = base();
    const effects = [{ kind: 'putNotes' as const, notes: [{ ...note, body: 'edited' }, { ...note, id: 'n2' }] }, { kind: 'deleteNotes' as const, ids: ['n1'] }];
    expect(normaliseSnapshot(applyEffects(applyEffects(s, effects), undoFor(s, effects)))).toEqual(normaliseSnapshot(s));
  });

  it('undoes capacity, break, and recovery changes deterministically (complements the P-41 property)', () => {
    const cap = { id: 'cap', day: '2026-10-29', minutes: 60, reason: 'x' };
    const brk = { id: 'br', day: '2026-10-26', minutes: 15, grantedAt: NOW, sessionIds: [] };
    const film: RecoveryItem = { id: 'f', kind: 'film', title: 'F', intensity: 'heavy', pinned: false, status: 'planned', createdAt: T, updatedAt: T };
    const s = base({ capacity: [cap], breaks: [brk], recovery: [film] });
    const effects = [
      // Each lookup runs against a non-empty list, so every branch is exercised on every run.
      { kind: 'reduceCapacity' as const, adjustment: { ...cap, minutes: 90 } },
      { kind: 'reduceCapacity' as const, adjustment: { ...cap, id: 'cap2' } },
      { kind: 'removeCapacity' as const, id: 'cap' },
      { kind: 'grantBreak' as const, break: { ...brk, minutes: 30 } },
      { kind: 'grantBreak' as const, break: { ...brk, id: 'br2' } },
      { kind: 'revokeBreak' as const, breakId: 'br' },
      { kind: 'putRecovery' as const, items: [{ ...film, pinned: true }, { ...film, id: 'g' }] },
      { kind: 'deleteRecovery' as const, ids: ['f'] },
    ];
    expect(normaliseSnapshot(applyEffects(applyEffects(s, effects), undoFor(s, effects)))).toEqual(normaliseSnapshot(s));
  });

  it('reports changed days for replaced and deleted blocks and removed capacity', () => {
    const s = base({
      blocks: [block('b', '2026-10-27T10:00:00.000Z', '2026-10-27T11:00:00.000Z')],
      capacity: [{ id: 'cap', day: '2026-10-30', minutes: 60, reason: 'x' }],
    });
    expect(followOnEvents(s, [{ kind: 'putBlocks', blocks: [block('b', '2026-10-28T10:00:00.000Z', '2026-10-28T11:00:00.000Z')] }])).toEqual([{ type: 'BlocksChanged', days: ['2026-10-27', '2026-10-28'] }]);
    expect(followOnEvents(s, [{ kind: 'deleteBlocks', ids: ['b', 'missing'] }, { kind: 'removeCapacity', id: 'cap' }])).toEqual([{ type: 'BlocksChanged', days: ['2026-10-27', '2026-10-30'] }]);
    expect(followOnEvents(s, [{ kind: 'notify', text: 'x' }])).toEqual([]);
  });

  it('normalises multiple gap signals independently of order', () => {
    const g = (topicId: string): ConceptGapSignal => ({ topicId, kind: 'blurt_miss', strength: 0.5, at: NOW });
    expect(normaliseSnapshot(base({ gapSignals: [g('b'), g('a')] }))).toEqual(normaliseSnapshot(base({ gapSignals: [g('a'), g('b')] })));
  });

  it('maps removed blocks from a rebalance diff', () => {
    const result = { blocks: [], diff: [{ kind: 'removed' as const, blockId: 'x', from: { start: NOW, end: NOW } }], unscheduled: [] };
    expect(effectsFromRebalance(result)).toEqual([{ kind: 'deleteBlocks', ids: ['x'] }]);
  });

  it('logs NO_RECOVERY_SLOT when a heavy block on an OVERLOAD day has nowhere to go', () => {
    const film: RecoveryItem = { id: 'f', kind: 'film', title: 'Film', intensity: 'heavy', pinned: false, status: 'planned', createdAt: T, updatedAt: T };
    // Zero capacity every day: any load is OVERLOAD, so no day qualifies as a recovery slot.
    const zero = { ...settings, capacityMinByWeekday: [0, 0, 0, 0, 0, 0, 0] };
    const s = base({
      settings: zero,
      recovery: [film],
      blocks: [
        // A pinned class every day for three weeks makes every candidate day OVERLOAD.
        ...Array.from({ length: 21 }, (_, i) => {
          const d = new Date(Date.parse('2026-10-26T09:00:00.000Z') + i * 86_400_000);
          return block(`c${i}`, d.toISOString(), new Date(d.getTime() + 3_600_000).toISOString(), { kind: 'class', pinned: true });
        }),
        block('fb', '2026-10-29T20:00:00.000Z', '2026-10-29T22:00:00.000Z', { kind: 'leisure', recoveryItemId: 'f', title: 'Film' }),
      ],
    });
    const out = cascade(s, [{ type: 'BlocksChanged', days: ['2026-10-29'] }]).steps.flat();
    expect(out.map((o) => o.rule)).toEqual(['leisure.deferOnOverload']);
    expect(out[0]!.summary).toBe('No recovery slot within 14 days for “Film” on Thu 29 Oct. The block was kept.');
    expect(out[0]!.effects).toEqual([{ kind: 'notify', text: 'NO_RECOVERY_SLOT' }]);
  });

  it('removes stale review tasks with their unpinned blocks', () => {
    const stale: Task = { id: 'fsrs-c-2026-10-20', title: 'Flashcard review', durationMin: 5, weight: 1, splittable: true, status: 'todo', source: 'fsrs', createdAt: T, updatedAt: T };
    const s = base({ tasks: [stale], blocks: [block('rb', '2026-10-26T12:00:00.000Z', '2026-10-26T12:05:00.000Z', { taskId: stale.id }), block('pinned', '2026-10-26T13:00:00.000Z', '2026-10-26T13:05:00.000Z', { taskId: stale.id, pinned: true })] });
    const r = cascade(s, [{ type: 'CardsSynced' }]);
    expect(r.snapshot.tasks).toEqual([]);
    expect(r.snapshot.blocks.map((b) => b.id)).toEqual(['pinned']);
  });
});
