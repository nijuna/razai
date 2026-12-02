import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Block, FocusSession, RecoveryItem, Settings, Task } from '../types';
import { addDays, toISO, toMs, zonedTimeToMs } from '../time';
import { newCardState } from '../fsrs';
import { applyEffects, normaliseSnapshot, undoFor, type DomainEvent, type Effect, type Snapshot } from './effects';
import { MAX_CASCADE_DEPTH, RULES, cascade, effectsFromRebalance, loadsFor, runRebalance } from './rules';

const T = '2026-01-01T00:00:00.000Z';
const TZ = 'UTC';
const MON = '2026-10-26';
const NOW = '2026-10-26T08:00:00.000Z';
const at = (d: number, min: number) => toISO(zonedTimeToMs(addDays(MON, d), min, TZ));
const settings: Settings = {
  id: 'settings', timeZone: TZ, capacityMinByWeekday: [120, 360, 360, 360, 360, 360, 240],
  workingHours: { startMin: 480, endMin: 1320 }, focusPreset: '25/5', interleave: false,
};
const block = (id: string, d: number, startMin: number, durMin: number, extra: Partial<Block> = {}): Block => ({
  id, kind: 'study', start: at(d, startMin), end: at(d, startMin + durMin), pinned: false, origin: 'user', createdAt: T, updatedAt: T, ...extra,
});
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: id, courseId: 'c1', durationMin: 120, weight: 3, deadline: at(3, 23 * 60), splittable: true, status: 'todo', source: 'manual', createdAt: T, updatedAt: T, ...extra,
});
const item = (id: string, extra: Partial<RecoveryItem> = {}): RecoveryItem => ({ id, kind: 'film', title: `Film ${id}`, intensity: 'heavy', pinned: false, status: 'planned', createdAt: T, updatedAt: T, ...extra });
const session = (id: string, startMin: number): FocusSession => ({ id, plannedMin: 25, breakMin: 5, startedAt: at(0, startMin), endedAt: at(0, startMin + 25), completed: true, createdAt: T, updatedAt: T });

/** Thursday is overloaded by study and an exam, with a heavy film in the evening. */
function snapshot(): Snapshot {
  return {
    now: NOW, timeZone: TZ, settings, courses: [],
    topics: [{ id: 't1', courseId: 'c1', title: 'Trees', order: 1, covered: true, keywords: ['tree'], createdAt: T, updatedAt: T }],
    assessments: [],
    tasks: [task('lab'), task('rev', { durationMin: 180 })],
    blocks: [
      block('exam', 3, 600, 180, { kind: 'exam', pinned: true, courseId: 'c1' }),
      block('lab-b', 3, 14 * 60, 120, { taskId: 'lab', courseId: 'c1' }),
      block('rev-b', 3, 16 * 60, 180, { taskId: 'rev', courseId: 'c1' }),
      block('film', 3, 21 * 60, 120, { kind: 'leisure', recoveryItemId: 'f', title: 'Film' }),
    ],
    notes: [{ id: 'n1', title: 'Trees', body: 'A ==tree== is acyclic.', courseId: 'c1', topicIds: ['t1'], createdAt: T, updatedAt: T }],
    cards: [{ id: 'card1', noteId: 'n1', kind: 'cloze', front: 'A [...] is acyclic.', back: 'tree', fsrs: newCardState(NOW), topicIds: ['t1'], createdAt: T, updatedAt: T }],
    recovery: [item('f'), item('m', { kind: 'sport', liveAt: at(2, 19 * 60), durationMin: 120, intensity: 'light', pinned: true, title: 'League match' })],
    focusSessions: [session('s1', 540), session('s2', 600)],
    breaks: [], capacity: [], gapSignals: [],
    blurts: [{ id: 'bl1', sourceId: 'src', topicIds: ['t1'], recallText: '', remembered: [], missed: ['tree'], score: 0, at: NOW }],
    assistant: [{ id: 'turn1', mode: 'socratic', prompt: 'q', response: 'a', confidence: 5, correct: false, topicIds: ['t1'], at: NOW, cached: true }],
  };
}

describe('core/rules individual rules', () => {
  it('defers the heavy film off the OVERLOAD Thursday and cascades without re-deferring', () => {
    const s = snapshot();
    expect(loadsFor(s, [addDays(MON, 3)])[0]!.band).toBe('OVERLOAD');
    const r = cascade(s, [{ type: 'BlocksChanged', days: [addDays(MON, 3)] }]);
    const out = r.steps.flat();
    expect(out.map((o) => o.rule)).toEqual(['leisure.deferOnOverload']);
    expect(out[0]!.summary).toMatch(/^Deferred “Film” from Thu 29 Oct 21:00 to (Sat 31 Oct|Sun 1 Nov) 21:00 because Thu 29 Oct is OVERLOAD\.$/);
    expect(r.snapshot.blocks.find((b) => b.id === 'film')!.start).not.toBe(s.blocks.find((b) => b.id === 'film')!.start);
  });

  it('protects a pinned live match, reduces capacity, and front-loads study when that day is loaded', () => {
    const s = snapshot();
    // Put the study on the match day (Wednesday) first.
    const s2 = applyEffects(s, [
      { kind: 'moveBlock', blockId: 'lab-b', to: { start: at(2, 9 * 60), end: at(2, 11 * 60) } },
      { kind: 'moveBlock', blockId: 'rev-b', to: { start: at(2, 12 * 60), end: at(2, 15 * 60) } },
    ]);
    const r = cascade(s2, [{ type: 'RecoveryPinned', itemId: 'm' }]);
    const first = r.steps[0]![0]!;
    expect(first.rule).toBe('leisure.protectLiveMatch');
    expect(r.snapshot.capacity).toEqual([{ id: 'cap-live-m', day: addDays(MON, 2), minutes: 150, reason: 'Live match: League match' }]);
    const match = r.snapshot.blocks.find((b) => b.recoveryItemId === 'm')!;
    expect(match.pinned).toBe(true);
    expect(first.summary).toMatch(/study rebalanced/);
    const studyWed = r.snapshot.blocks.filter((b) => b.taskId && b.start.startsWith(addDays(MON, 2))).length;
    expect(studyWed).toBeLessThan(2);
  });

  it('unlocks a Recovery Break after two completed sessions, once', () => {
    const s = snapshot();
    const r = cascade(s, [{ type: 'FocusSessionCompleted', sessionId: 's2' }]);
    expect(r.snapshot.breaks).toMatchObject([{ id: `break-${MON}-0`, minutes: 15, sessionIds: ['s1', 's2'] }]);
    const again = cascade(r.snapshot, [{ type: 'FocusSessionCompleted', sessionId: 's2' }]);
    expect(again.steps).toEqual([]);
  });

  it('turns Blurting misses, card lapses, and overconfidence into gap signals with source keys', () => {
    const s = snapshot();
    const missed = [{ label: 'tree', stems: ['tree'], weight: 1, topicIds: ['t1'] }];
    const r = cascade(s, [
      { type: 'BlurtScored', attemptId: 'bl1', missed },
      { type: 'CardsReviewed', reviews: [{ reviewId: 'r1', cardId: 'card1', rating: 1 }] },
      { type: 'ConfidenceRecorded', turnId: 'turn1' },
    ]);
    expect(r.snapshot.gapSignals.map((g) => [g.kind, g.strength, g.sourceKey])).toEqual([
      ['blurt_miss', 1, 'recall.blurtToGaps:bl1'],
      ['card_lapse', 0.5, 'recall.lapseToGaps:r1'],
      ['low_confidence', 1.5, 'assistant.calibrationToGaps:turn1'],
    ]);
  });

  it('creates and removes flashcard review tasks for the Planner', () => {
    const s = snapshot();
    const r = cascade(s, [{ type: 'CardsSynced' }]);
    expect(r.snapshot.tasks.filter((t) => t.source === 'fsrs').map((t) => t.id)).toEqual([`fsrs-c1-${MON}`]);
    const noCards = { ...r.snapshot, cards: [] };
    const r2 = cascade(noCards, [{ type: 'CardsSynced' }]);
    expect(r2.snapshot.tasks.some((t) => t.source === 'fsrs')).toBe(false);
  });

  it('maps a rebalance diff to effects that reproduce its blocks', () => {
    const s = snapshot();
    const result = runRebalance(s);
    const after = applyEffects(s, effectsFromRebalance(result));
    const sort = (bs: Block[]) => [...bs].sort((a, b) => a.id.localeCompare(b.id)).map((b) => `${b.id}@${b.start}-${b.end}`);
    expect(sort(after.blocks)).toEqual(sort(result.blocks));
  });
});

// ---------- Properties ----------

const arbEvent = fc.oneof(
  fc.record({ type: fc.constant('BlocksChanged' as const), days: fc.uniqueArray(fc.integer({ min: -2, max: 10 }).map((d) => addDays(MON, d)), { minLength: 1, maxLength: 4 }) }),
  fc.record({ type: fc.constant('RecoveryPinned' as const), itemId: fc.constantFrom('m', 'f', 'nope') }),
  fc.record({ type: fc.constant('FocusSessionCompleted' as const), sessionId: fc.constantFrom('s1', 's2', 'nope') }),
  fc.constant({ type: 'CardsSynced' as const }),
  fc.record({ type: fc.constant('ConfidenceRecorded' as const), turnId: fc.constantFrom('turn1', 'nope') }),
  fc.record({ type: fc.constant('CardsReviewed' as const), reviews: fc.array(fc.record({ reviewId: fc.uuid(), cardId: fc.constant('card1'), rating: fc.constantFrom<1 | 2 | 3 | 4>(1, 3) }), { maxLength: 2 }) }),
) as fc.Arbitrary<DomainEvent>;

describe('core/rules cascade properties', () => {
  it('P-40: a cascade terminates within the depth limit for any event sequence', () => {
    fc.assert(
      fc.property(fc.array(arbEvent, { minLength: 1, maxLength: 6 }), (events) => {
        const r = cascade(snapshot(), events);
        expect(r.steps.length).toBeLessThanOrEqual(MAX_CASCADE_DEPTH);
        for (const o of r.steps.flat()) expect(o.depth).toBeLessThan(MAX_CASCADE_DEPTH);
      }),
      { numRuns: 60 },
    );
  });

  it('stops a runaway rule at depth 3 and reports it', () => {
    const pingPong = {
      id: 'test.pingPong', module: 'planner' as const, on: ['BlocksChanged' as const],
      run: (_e: DomainEvent, s: Snapshot) => {
        const b = s.blocks.find((x) => x.id === 'film')!;
        const shifted = toISO(toMs(b.start) + 60_000);
        return [{ rule: 'test.pingPong', module: 'planner' as const, key: `p:${shifted}`, persistent: false, summary: 'shift', effects: [{ kind: 'moveBlock' as const, blockId: 'film', to: { start: shifted, end: toISO(toMs(b.end) + 60_000) } }] }];
      },
    };
    const r = cascade(snapshot(), [{ type: 'BlocksChanged', days: [addDays(MON, 3)] }], { rules: [pingPong] });
    expect(r.steps).toHaveLength(3);
    expect(r.limited).toBe(true);
  });

  it('P-41: applying effects and then their undo restores the snapshot', () => {
    const s = snapshot();
    const arbEffect = fc.oneof(
      fc.record({ kind: fc.constant('moveBlock' as const), blockId: fc.constantFrom('film', 'lab-b', 'missing'), to: fc.integer({ min: 0, max: 6 }).map((d) => ({ start: at(d, 600), end: at(d, 660) })) }),
      fc.constant({ kind: 'putBlocks' as const, blocks: [block('new', 1, 600, 60), { ...block('film', 5, 600, 60), kind: 'leisure' as const }] }),
      fc.constant({ kind: 'deleteBlocks' as const, ids: ['lab-b', 'missing'] }),
      fc.constant({ kind: 'upsertTasks' as const, tasks: [task('lab', { durationMin: 30 }), task('t-new')] }),
      fc.constant({ kind: 'deleteTasks' as const, ids: ['rev'] }),
      fc.constant({ kind: 'putNotes' as const, notes: [{ ...snapshot().notes[0]!, body: 'changed' }] }),
      fc.constant({ kind: 'putRecovery' as const, items: [item('f', { pinned: true })] }),
      fc.constant({ kind: 'putRecovery' as const, items: [item('new-item')] }),
      fc.constant({ kind: 'deleteRecovery' as const, ids: ['f', 'missing'] }),
      fc.constant({ kind: 'addGapSignals' as const, sourceKey: 'k1', signals: [{ topicId: 't1', kind: 'blurt_miss' as const, strength: 0.4, at: NOW }] }),
      fc.constant({ kind: 'removeGapSignals' as const, sourceKey: 'k1' }),
      fc.constant({ kind: 'grantBreak' as const, break: { id: 'br', day: MON, minutes: 15, grantedAt: NOW, sessionIds: [] } }),
      fc.constant({ kind: 'revokeBreak' as const, breakId: 'br' }),
      fc.constant({ kind: 'reduceCapacity' as const, adjustment: { id: 'cap', day: MON, minutes: 60, reason: 'x' } }),
      fc.constant({ kind: 'removeCapacity' as const, id: 'cap' }),
    ) as fc.Arbitrary<Effect>;
    fc.assert(
      fc.property(fc.array(arbEffect, { maxLength: 8 }), (effects) => {
        const after = applyEffects(s, effects);
        const restored = applyEffects(after, undoFor(s, effects));
        expect(normaliseSnapshot(restored)).toEqual(normaliseSnapshot(s));
      }),
    );
  });

  it('P-42: the same event twice yields effects only once', () => {
    fc.assert(
      fc.property(arbEvent, (event) => {
        const once = cascade(snapshot(), [event]);
        const twice = cascade(snapshot(), [event, event]);
        expect(normaliseSnapshot(twice.snapshot)).toEqual(normaliseSnapshot(once.snapshot));
        expect(twice.steps.flat().map((o) => o.key)).toEqual(once.steps.flat().map((o) => o.key));
        // Persistent keys already in the log are skipped on a later dispatch.
        const logged = new Set(once.steps.flat().filter((o) => o.persistent).map((o) => o.key));
        const later = cascade(once.snapshot, [event], { loggedKeys: logged });
        expect(later.steps.flat().filter((o) => o.persistent)).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });

  it('keeps a fixed rule order', () => {
    expect(RULES.map((r) => r.id)).toEqual([
      'leisure.protectLiveMatch', 'leisure.deferOnOverload', 'focus.unlockBreak', 'recall.blurtToGaps', 'recall.lapseToGaps', 'notes.cardsToPlanner', 'assistant.calibrationToGaps',
    ]);
  });
});
