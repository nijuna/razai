import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { bandForRatio, computeDailyLoad, computeWeekLoad, LOAD_BANDS, deadlinePressure } from './index';
import type { Assessment, Block, BlockKind, Task } from '../types';
import { zonedTimeToMs, toISO } from '../time';

const T = '2026-01-01T00:00:00.000Z';
const TZ = 'UTC';
const DAY = '2026-10-29';

const block = (id: string, kind: BlockKind, startMin: number, durMin: number, extra: Partial<Block> = {}, day = DAY, tz = TZ): Block => ({
  id,
  kind,
  start: toISO(zonedTimeToMs(day, startMin, tz)),
  end: toISO(zonedTimeToMs(day, startMin + durMin, tz)),
  pinned: false,
  origin: 'user',
  createdAt: T,
  updatedAt: T,
  ...extra,
});

const task = (id: string, weight: Task['weight']): Task => ({
  id,
  title: id,
  durationMin: 60,
  weight,
  splittable: true,
  status: 'todo',
  source: 'manual',
  createdAt: T,
  updatedAt: T,
});

const assessment = (id: string, weightPct: number, dueAt: string): Assessment => ({
  id,
  courseId: 'c1',
  title: id,
  category: 'exam',
  weightPct,
  dueAt,
  topicIds: [],
  createdAt: T,
  updatedAt: T,
});

const load = (blocks: Block[], tasks: Task[] = [], assessments: Assessment[] = [], capacityMin = 360, day = DAY, tz = TZ) =>
  computeDailyLoad({ day, blocks, tasks: new Map(tasks.map((t) => [t.id, t])), assessments, capacityMin, timeZone: tz });

const arbBlock = fc
  .record({
    kind: fc.constantFrom<BlockKind>('study', 'class', 'exam', 'leisure', 'review', 'break'),
    start: fc.integer({ min: 0, max: 22 * 60 }),
    dur: fc.integer({ min: 5, max: 180 }),
    course: fc.constantFrom('c1', 'c2', 'c3', 'c4', undefined),
    weight: fc.constantFrom<Task['weight']>(1, 2, 3),
  });

describe('core/load computeDailyLoad', () => {
  it('scores effort by cognitive weight and block kind', () => {
    const r = load(
      [
        block('s1', 'study', 9 * 60, 120, { taskId: 't3', courseId: 'c1' }), // 2h × 2.0 = 4
        block('c', 'class', 13 * 60, 60, { courseId: 'c2' }), // 1h × 1.0 = 1
        block('x', 'exam', 15 * 60, 60, { courseId: 'c2' }), // 1h × 2.5 = 2.5
        block('l', 'leisure', 20 * 60, 120), // 0
      ],
      [task('t3', 3)],
    );
    expect(r.breakdown.effort).toBeCloseTo(7.5, 9);
    expect(r.breakdown.switching).toBe(0);
    expect(r.score).toBeCloseTo(7.5, 9);
    expect(r.ratio).toBeCloseTo(7.5 / 6, 9);
    expect(r.band).toBe('OVERLOAD');
    expect(r.breakdown.minutesByKind.leisure).toBe(120);
  });

  it('adds deadline pressure for ungraded assessments due within seven days', () => {
    // A 30% exam due tomorrow: 0.3 × (6/7) × 3 ≈ 0.771.
    const p = deadlinePressure(DAY, [assessment('m', 30, '2026-10-30T10:00:00Z')], TZ);
    expect(p).toBeCloseTo(0.3 * (6 / 7) * 3, 9);
    expect(deadlinePressure(DAY, [assessment('m', 30, '2026-10-29T10:00:00Z')], TZ)).toBe(0); // same day
    expect(deadlinePressure(DAY, [assessment('m', 30, '2026-11-06T10:00:00Z')], TZ)).toBe(0); // 8 days
  });

  it('adds switching cost beyond two courses', () => {
    const r = load(['c1', 'c2', 'c3', 'c4'].map((c, i) => block(`b${i}`, 'class', 8 * 60 + i * 60, 60, { courseId: c })));
    expect(r.breakdown.switching).toBeCloseTo(0.5, 9);
  });

  it('treats any load on a zero-capacity day as OVERLOAD', () => {
    expect(load([block('s', 'study', 600, 30)], [], [], 0).band).toBe('OVERLOAD');
    expect(load([], [], [], 0).band).toBe('LIGHT');
  });

  it('counts only the part of a midnight-spanning block that falls on the day', () => {
    const b = block('late', 'class', 23 * 60, 120); // 23:00-01:00
    expect(load([b]).breakdown.effort).toBeCloseTo(1, 9);
    expect(load([b], [], [], 360, '2026-10-30').breakdown.effort).toBeCloseTo(1, 9);
  });

  it('P-05: adding a block never lowers the score', () => {
    fc.assert(
      fc.property(fc.array(arbBlock, { maxLength: 12 }), arbBlock, (rows, extra) => {
        const mkBlock = (r: typeof extra, i: number) =>
          block(`b${i}`, r.kind, r.start, r.dur, { courseId: r.course, taskId: `t${i}` });
        const tasks = [...rows, extra].map((r, i) => task(`t${i}`, r.weight));
        const base = rows.map(mkBlock);
        const before = load(base, tasks).score;
        const after = load([...base, mkBlock(extra, rows.length)], tasks).score;
        expect(after).toBeGreaterThanOrEqual(before - 1e-9);
      }),
    );
  });

  it('P-06: the band is monotonic in the ratio', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 5, noNaN: true }), fc.double({ min: 0, max: 5, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(LOAD_BANDS.indexOf(bandForRatio(lo))).toBeLessThanOrEqual(LOAD_BANDS.indexOf(bandForRatio(hi)));
      }),
    );
    expect([0.49, 0.5, 0.84, 0.85, 1.09, 1.1].map(bandForRatio)).toEqual([
      'LIGHT', 'BALANCED', 'BALANCED', 'HIGH', 'HIGH', 'OVERLOAD',
    ]);
  });

  it('P-08: buckets blocks correctly on the fall-back DST day', () => {
    const NY = 'America/New_York';
    const day = '2026-11-01';
    // 00:30-03:30 local on a 25-hour day spans four real hours.
    const b = block('dst', 'class', 30, 180, {}, day, NY);
    const r = load([b], [], [], 360, day, NY);
    expect(r.breakdown.effort).toBeCloseTo(4, 9);
    // A block from 23:00 the evening before to 01:00 contributes its after-midnight part only.
    const prev = block('prev', 'class', 23 * 60, 120, {}, '2026-10-31', NY);
    expect(load([prev], [], [], 360, day, NY).breakdown.effort).toBeCloseTo(1, 9);
  });

  it('computes a week of loads with per-day capacity', () => {
    const week = computeWeekLoad({
      firstDay: '2026-10-26',
      days: 7,
      blocks: [block('s', 'study', 600, 240)],
      tasks: new Map(),
      assessments: [],
      timeZone: TZ,
      capacityMinForDay: (d) => (d === '2026-11-01' ? 0 : 360),
    });
    expect(week).toHaveLength(7);
    expect(week[3]!.day).toBe(DAY);
    expect(week[3]!.score).toBeCloseTo(6, 9);
    expect(week[6]!.capacityMin).toBe(0);
  });
});
