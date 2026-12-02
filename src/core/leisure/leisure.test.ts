import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Block, FocusSession, RecoveryItem, Task } from '../types';
import { computeDailyLoad, type DailyLoad, type LoadBand } from '../load';
import { capacityForDays, rebalance } from '../planner';
import { addDays, toDayKey, toISO, toMs, zonedTimeToMs } from '../time';
import { breakUnlocks, effectiveCapacityMin, planLeisure } from './index';

const T = '2026-01-01T00:00:00.000Z';
const TZ = 'UTC';
const MON = '2026-10-26';
const NOW = '2026-10-26T08:00:00.000Z';
const at = (d: number, min: number) => toISO(zonedTimeToMs(addDays(MON, d), min, TZ));
const block = (id: string, d: number, startMin: number, durMin: number, extra: Partial<Block> = {}): Block => ({
  id, kind: 'leisure', start: at(d, startMin), end: at(d, startMin + durMin), pinned: false, origin: 'user', createdAt: T, updatedAt: T, ...extra,
});
const item = (id: string, extra: Partial<RecoveryItem> = {}): RecoveryItem => ({
  id, kind: 'film', title: id, intensity: 'heavy', pinned: false, status: 'planned', createdAt: T, updatedAt: T, ...extra,
});
const load = (day: string, band: LoadBand): DailyLoad => ({
  day, band, score: 0, ratio: 0, capacityMin: 360, breakdown: { effort: 0, pressure: 0, switching: 0, courseIds: [], minutesByKind: {} },
});
const week = (bands: Partial<Record<number, LoadBand>>) => Array.from({ length: 21 }, (_, i) => load(addDays(MON, i), bands[i] ?? 'BALANCED'));

describe('core/leisure planLeisure', () => {
  it('defers a heavy film on an OVERLOAD Thursday to the weekend at the same time', () => {
    const r = planLeisure({ days: week({ 3: 'OVERLOAD', 5: 'HIGH' }), blocks: [block('film', 3, 21 * 60, 135, { recoveryItemId: 'f' })], items: [item('f')], now: NOW, timeZone: TZ });
    expect(r.moves).toEqual([
      { blockId: 'film', from: { start: at(3, 1260), end: at(3, 1395) }, to: { start: at(6, 1260), end: at(6, 1395) }, fromDay: addDays(MON, 3), toDay: addDays(MON, 6), reason: 'OVERLOAD' },
    ]);
  });

  it('prefers weekends over a LIGHT weekday, and falls back to a LIGHT weekday', () => {
    const blocks = [block('film', 3, 1260, 120, { recoveryItemId: 'f' })];
    expect(planLeisure({ days: week({ 3: 'HIGH', 4: 'LIGHT' }), blocks, items: [item('f')], now: NOW, timeZone: TZ }).moves[0]!.toDay).toBe(addDays(MON, 5));
    const noWeekend = week({ 3: 'HIGH', 4: 'LIGHT', 5: 'HIGH', 6: 'OVERLOAD', 12: 'HIGH', 13: 'HIGH' });
    expect(planLeisure({ days: noWeekend, blocks, items: [item('f')], now: NOW, timeZone: TZ }).moves[0]!.toDay).toBe(addDays(MON, 4));
  });

  it('finds another free slot when the same time is taken, and never overlaps', () => {
    const blocks = [block('film', 3, 1260, 120, { recoveryItemId: 'f' }), block('party', 5, 1200, 180, { recoveryItemId: 'p' })];
    const r = planLeisure({ days: week({ 3: 'OVERLOAD' }), blocks, items: [item('f'), item('p', { intensity: 'light' })], now: NOW, timeZone: TZ });
    expect(r.moves[0]!.toDay).toBe(addDays(MON, 5));
    expect(toMs(r.moves[0]!.to.end) <= toMs(at(5, 1200)) || toMs(r.moves[0]!.to.start) >= toMs(at(5, 1380))).toBe(true);
  });

  it('leaves light, pinned, past, and BALANCED-day leisure alone', () => {
    const blocks = [
      block('light', 3, 1200, 60, { recoveryItemId: 'l' }),
      block('pinned', 3, 1300, 60, { recoveryItemId: 'f', pinned: true }),
      block('past', 0, 7 * 60, 60, { recoveryItemId: 'f' }),
      block('calm', 1, 1200, 60, { recoveryItemId: 'f' }),
    ];
    const r = planLeisure({ days: week({ 0: 'OVERLOAD', 3: 'OVERLOAD' }), blocks, items: [item('f'), item('l', { intensity: 'light' })], now: NOW, timeZone: TZ });
    expect(r.moves).toEqual([]);
  });

  it('protects pinned live matches and reduces capacity by duration plus 30 minutes', () => {
    const blocks = [block('match', 3, 1110, 105, { recoveryItemId: 'm', pinned: true })];
    const r = planLeisure({ days: week({ 3: 'OVERLOAD' }), blocks, items: [item('m', { kind: 'sport', liveAt: at(3, 1110), pinned: true, intensity: 'heavy' })], now: NOW, timeZone: TZ });
    expect(r.protected).toEqual(['match']);
    expect(r.capacityReductions).toEqual({ [addDays(MON, 3)]: 135 });
    expect(r.moves).toEqual([]);
  });

  const arbScenario = fc.record({
    bands: fc.array(fc.constantFrom<LoadBand>('LIGHT', 'BALANCED', 'HIGH', 'OVERLOAD'), { minLength: 21, maxLength: 21 }),
    blocks: fc.array(
      fc.record({ d: fc.integer({ min: 0, max: 13 }), h: fc.integer({ min: 8, max: 21 }), dur: fc.integer({ min: 1, max: 6 }).map((n) => n * 30), heavy: fc.boolean(), pinned: fc.boolean(), live: fc.boolean() }),
      { maxLength: 12 },
    ),
  });
  type Scenario = { bands: LoadBand[]; blocks: { d: number; h: number; dur: number; heavy: boolean; pinned: boolean; live: boolean }[] };
  const build = (s: Scenario) => {
    const blocks = s.blocks.map((b, i) => block(`b${i}`, b.d, b.h * 60, b.dur, { recoveryItemId: `i${i}`, pinned: b.pinned && !b.live }));
    const items = s.blocks.map((b, i) => item(`i${i}`, { intensity: b.heavy ? 'heavy' : 'light', ...(b.live ? { kind: 'sport' as const, liveAt: at(b.d, b.h * 60), pinned: b.pinned } : {}) }));
    const days = s.bands.map((band, i) => load(addDays(MON, i), band));
    return { blocks, items, days };
  };

  it('P-37: heavy, unpinned leisure on an OVERLOAD day is always moved or reported', () => {
    fc.assert(
      fc.property(arbScenario, (s) => {
        const { blocks, items, days } = build(s);
        const r = planLeisure({ days, blocks, items, now: NOW, timeZone: TZ });
        const handled = new Set([...r.moves.map((m) => m.blockId), ...r.unplaced.map((u) => u.blockId)]);
        blocks.forEach((b, i) => {
          const it = items[i]!;
          const day = toDayKey(b.start, TZ);
          const band = days.find((d) => d.day === day)!.band;
          const eligible = it.intensity === 'heavy' && !b.pinned && !it.pinned && band === 'OVERLOAD' && toMs(b.start) >= toMs(NOW);
          if (eligible) expect(handled.has(b.id)).toBe(true);
        });
        // Moves never overlap any other block's final position.
        const final = blocks.map((b) => {
          const m = r.moves.find((x) => x.blockId === b.id);
          return { id: b.id, s: toMs(m ? m.to.start : b.start), e: toMs(m ? m.to.end : b.end) };
        });
        for (const m of r.moves) {
          const me = final.find((f) => f.id === m.blockId)!;
          for (const o of final) if (o.id !== me.id) expect(me.s < o.e && o.s < me.e).toBe(false);
        }
      }),
    );
  });

  it('P-38: pinned blocks and pinned live matches never appear in moves', () => {
    fc.assert(
      fc.property(arbScenario, (s) => {
        const { blocks, items, days } = build(s);
        const r = planLeisure({ days, blocks, items, now: NOW, timeZone: TZ });
        for (const m of r.moves) {
          const i = Number(m.blockId.slice(1));
          expect(blocks[i]!.pinned).toBe(false);
          expect(items[i]!.pinned).toBe(false);
        }
        for (const id of r.protected) expect(r.moves.some((m) => m.blockId === id)).toBe(false);
      }),
    );
  });

  it('P-39: a pinned match on Thursday front-loads study onto earlier days and keeps Thursday within its reduced capacity', () => {
    const caps = [120, 360, 360, 360, 360, 360, 240];
    const task = (id: string, dur: number): Task => ({ id, title: id, courseId: id, durationMin: dur, weight: 2, deadline: at(3, 23 * 60 + 59), splittable: true, status: 'todo', source: 'manual', createdAt: T, updatedAt: T });
    // Monday and Tuesday are mostly blocked, so without the match the rebalancer uses Thursday.
    const classes = [0, 1].flatMap((d) => [8, 10, 12, 14, 16, 18].map((h) => ({ ...block(`c${d}-${h}`, d, h * 60, 90), kind: 'class' as const, pinned: true })));
    const match = block('match', 3, 18 * 60 + 30, 105, { recoveryItemId: 'm', pinned: true });
    const items = [item('m', { kind: 'sport', liveAt: at(3, 1110), pinned: true })];
    const tasks = [task('a', 240), task('b', 240), task('c', 180)];
    const blocks = [...classes, match];
    const days = Array.from({ length: 7 }, (_, i) => addDays(MON, i));
    const loads = (bs: Block[], capFor: (d: string) => number) =>
      days.map((day) => computeDailyLoad({ day, blocks: bs, tasks: new Map(tasks.map((t) => [t.id, t])), assessments: [], capacityMin: capFor(day), timeZone: TZ }));

    const plan = planLeisure({ days: loads(blocks, () => 360), blocks, items, now: NOW, timeZone: TZ });
    const adjustments = Object.entries(plan.capacityReductions).map(([day, minutes]) => ({ day, minutes }));
    const capFor = (d: string) => effectiveCapacityMin(d, caps, adjustments);
    expect(capFor(addDays(MON, 3))).toBe(360 - 135);

    const run = (capacityMinByDay: Record<string, number>) =>
      rebalance({ now: NOW, timeZone: TZ, horizonDays: 7, tasks, blocks, capacityMinByDay, workingHours: { startMin: 480, endMin: 1320 }, interleave: false });
    const plain = run(capacityForDays(MON, 7, caps));
    const reduced = run(Object.fromEntries(days.map((d) => [d, capFor(d)])));
    const studyOn = (bs: Block[], d: number) => bs.filter((b) => b.taskId && toDayKey(b.start, TZ) === addDays(MON, d)).reduce((s, b) => s + (toMs(b.end) - toMs(b.start)) / 60_000, 0);

    expect(studyOn(reduced.blocks, 3)).toBeLessThan(studyOn(plain.blocks, 3));
    expect(studyOn(reduced.blocks, 2)).toBeGreaterThanOrEqual(studyOn(plain.blocks, 2));
    const thu = loads(reduced.blocks, capFor)[3]!;
    expect(thu.ratio).toBeLessThanOrEqual(1.0 + 1e-9);
    // No study overlaps the match, and none is placed after it starts beyond the reduced capacity.
    for (const b of reduced.blocks.filter((x) => x.taskId)) expect(toMs(b.start) < toMs(match.end) && toMs(match.start) < toMs(b.end)).toBe(false);
  });
});

describe('core/leisure breakUnlocks', () => {
  const session = (id: string, startMin: number, plannedMin: 25 | 50, completed = true): FocusSession => ({
    id, plannedMin, breakMin: plannedMin === 25 ? 5 : 10, startedAt: at(0, startMin), endedAt: at(0, startMin + plannedMin), completed, createdAt: T, updatedAt: T,
  });
  it('unlocks one break per two completed sessions on the day', () => {
    const day = MON;
    expect(breakUnlocks([session('a', 540, 25)], day, TZ)).toEqual({ unlocked: 0, minutes: 0, breaks: [] });
    expect(breakUnlocks([session('a', 540, 25), session('x', 560, 25, false), session('b', 600, 25)], day, TZ)).toEqual({
      unlocked: 1, minutes: 15, breaks: [{ index: 0, minutes: 15, sessionIds: ['a', 'b'] }],
    });
    const long = breakUnlocks([session('a', 540, 50), session('b', 600, 50), session('c', 660, 25), session('d', 700, 25)], day, TZ);
    expect(long.breaks.map((b) => b.minutes)).toEqual([30, 15]);
    expect(breakUnlocks([session('a', 540, 25), session('b', 600, 25)], addDays(MON, 1), TZ).unlocked).toBe(0);
  });
});
