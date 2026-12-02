import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import Dexie from 'dexie';
import { addDays, dayRange, toDayKey } from '@core/time';
import { normaliseSnapshot, type DomainEvent } from '@core/rules';
import { dueCards } from '@core/fsrs';
import { buildConceptGraph, detectConceptGaps } from '@core/graph';
import { getDb, releaseDb } from './workspace';
import { loadDemoStudent } from './seed/loadDemo';
import { dispatch, loadSnapshot, recordAction, undoEntry } from './events';

const NOW = '2026-10-26T03:00:00.000Z'; // Monday 08:00 PKT
const TZ = 'Asia/Karachi';
const THU = '2026-10-29';

async function seeded() {
  releaseDb('demo');
  await Dexie.delete('razai-demo');
  await loadDemoStudent(NOW, TZ);
  return getDb('demo');
}

describe('Demo Student seed invariants (design §9)', () => {
  beforeEach(async () => void (await seeded()));

  it('starts with a leisure deferral and review tasks in the Activity Log', async () => {
    const db = getDb('demo');
    const log = await db.activity.orderBy('at').toArray();
    expect(log.map((e) => e.rule)).toEqual(['leisure.deferOnOverload', 'notes.cardsToPlanner']);
    expect(log[0]!.summary).toMatch(/^Deferred “Film: Oppenheimer” from Thu 29 Oct 21:00 to Sun 1 Nov 21:00 because Thu 29 Oct is OVERLOAD\.$/);
    const film = (await db.blocks.get('b-thu-film'))!;
    expect(toDayKey(film.start, TZ)).toBe('2026-11-01');
    expect(await db.tasks.filter((t) => t.source === 'fsrs').count()).toBeGreaterThan(0);
  });

  it('has a card due today and at least two Concept Gaps, one assessed within 14 days', async () => {
    const db = getDb('demo');
    const s = await loadSnapshot(db, NOW);
    expect(dueCards(s.cards, NOW).length).toBeGreaterThanOrEqual(1);
    const graph = buildConceptGraph({ notes: s.notes, sources: await db.sources.toArray(), topics: s.topics });
    const gaps = detectConceptGaps({ topics: s.topics, graph, gapSignals: s.gapSignals, assessments: s.assessments, now: NOW });
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    expect(gaps.some((g) => g.dueSoonAssessmentId)).toBe(true);
  });
});

describe('dispatcher', () => {
  beforeEach(async () => void (await seeded()));

  it('undoes a deferral from the Activity Log and does not re-apply it', async () => {
    const db = getDb('demo');
    const entry = (await db.activity.toArray()).find((e) => e.rule === 'leisure.deferOnOverload')!;
    expect(await undoEntry(db, entry.id)).toBe(true);
    expect(toDayKey((await db.blocks.get('b-thu-film'))!.start, TZ)).toBe(THU);
    // A later change on Thursday does not defer the same block again (persistent key, even after Undo).
    const again = await dispatch(db, [{ type: 'BlocksChanged', days: [THU] }], { now: NOW });
    expect(again).toEqual([]);
  });

  it('protects a newly pinned live match and front-loads the day', async () => {
    const db = getDb('demo');
    const item = (await db.recovery.get('r-match-2'))!;
    expect(item.pinned).toBe(false);
    await db.recovery.put({ ...item, pinned: true, updatedAt: NOW });
    const entries = await dispatch(db, [{ type: 'RecoveryPinned', itemId: item.id }], { now: NOW });
    expect(entries[0]!.rule).toBe('leisure.protectLiveMatch');
    const cap = await db.capacity.get('cap-live-r-match-2');
    expect(cap).toMatchObject({ day: toDayKey(item.liveAt!, TZ), minutes: (item.durationMin ?? 120) + 30 });
    expect((await db.blocks.filter((b) => b.recoveryItemId === item.id).first())?.pinned).toBe(true);
    // Undo restores capacity and removes the created block.
    expect(await undoEntry(db, entries[0]!.id)).toBe(true);
    expect(await db.capacity.count()).toBe(0);
    expect(await db.blocks.filter((b) => b.recoveryItemId === item.id).count()).toBe(0);
  });

  it('records a user action with Undo and dispatches its follow-on events', async () => {
    const db = getDb('demo');
    const film = (await db.blocks.get('b-thu-film'))!;
    // Moving the film back to Thursday by hand is a user action; the rule does not fight it (key already logged).
    const { entry, cascade } = await recordAction(
      db,
      { rule: 'test.move', module: 'planner', origin: 'user', summary: 'moved', effects: [{ kind: 'moveBlock', blockId: film.id, to: { start: '2026-10-29T16:00:00.000Z', end: '2026-10-29T18:15:00.000Z' } }] },
      { now: NOW },
    );
    expect(cascade).toEqual([]);
    expect(await undoEntry(db, entry.id)).toBe(true);
    expect((await db.blocks.get(film.id))!.start).toBe(film.start);
  });

  const arbEvent = fc.oneof(
    fc.record({ type: fc.constant('BlocksChanged' as const), days: fc.uniqueArray(fc.integer({ min: 0, max: 13 }).map((d) => addDays('2026-10-26', d)), { minLength: 1, maxLength: 3 }) }),
    fc.record({ type: fc.constant('RecoveryPinned' as const), itemId: fc.constantFrom('r-match', 'r-match-2', 'r-film') }),
    fc.record({ type: fc.constant('FocusSessionCompleted' as const), sessionId: fc.constantFrom('f-1', 'f-2', 'f-3') }),
    fc.constant({ type: 'CardsSynced' as const }),
  ) as fc.Arbitrary<DomainEvent>;

  it('P-40/P-42 (IndexedDB): cascades terminate, stay within depth 3, and repeated events add nothing', async () => {
    const db = getDb('demo');
    await fc.assert(
      fc.asyncProperty(fc.array(arbEvent, { minLength: 1, maxLength: 4 }), async (events) => {
        const first = await dispatch(db, events, { now: NOW });
        for (const e of first) expect(e.depth).toBeLessThan(3);
        const before = normaliseSnapshot(await loadSnapshot(db, NOW));
        const second = await dispatch(db, events, { now: NOW });
        expect(second.filter((e) => e.rule !== 'dispatcher')).toEqual([]);
        expect(normaliseSnapshot(await loadSnapshot(db, NOW))).toEqual(before);
      }),
      { numRuns: 12 },
    );
  });

  it('P-41 (IndexedDB): undoing every entry in reverse restores the seeded state', async () => {
    const db = getDb('demo');
    const seededLog = new Set((await db.activity.toArray()).map((e) => e.id));
    const initial = normaliseSnapshot(await loadSnapshot(db, NOW));
    const item = (await db.recovery.get('r-match-2'))!;
    await db.recovery.put({ ...item, pinned: true, updatedAt: NOW });
    await dispatch(db, [{ type: 'RecoveryPinned', itemId: item.id }, { type: 'BlocksChanged', days: dayRange('2026-10-26', 14) }], { now: NOW });
    await db.recovery.put(item);
    const added = (await db.activity.orderBy('at').toArray()).filter((e) => !seededLog.has(e.id)).reverse();
    expect(added.length).toBeGreaterThan(0);
    for (const e of added) await undoEntry(db, e.id);
    expect(normaliseSnapshot(await loadSnapshot(db, NOW))).toEqual(initial);
  });
});
