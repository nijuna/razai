import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  countAdjacentSameCourse,
  freeGaps,
  minAdjacentSameCourse,
  rebalance,
  type RebalanceInput,
} from './rebalance';
import { capacityForDays } from './capacity';
import type { Block, Task } from '../types';
import { addDays, toISO, toMs, zonedTimeToMs } from '../time';

const T = '2026-01-01T00:00:00.000Z';
const TZ = 'UTC';
const MON = '2026-10-26';
const NOW = '2026-10-26T08:00:00.000Z';
const at = (dayOffset: number, minute: number, tz = TZ): string => toISO(zonedTimeToMs(addDays(MON, dayOffset), minute, tz));

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  durationMin: 60,
  weight: 2,
  splittable: true,
  status: 'todo',
  source: 'manual',
  createdAt: T,
  updatedAt: T,
  ...extra,
});

const block = (id: string, start: string, end: string, extra: Partial<Block> = {}): Block => ({
  id,
  kind: 'study',
  start,
  end,
  pinned: false,
  origin: 'user',
  createdAt: T,
  updatedAt: T,
  ...extra,
});

const baseInput = (over: Partial<RebalanceInput>): RebalanceInput => ({
  now: NOW,
  timeZone: TZ,
  horizonDays: 7,
  tasks: [],
  blocks: [],
  capacityMinByDay: capacityForDays(MON, 7, [0, 360, 360, 360, 360, 360, 240]),
  workingHours: { startMin: 8 * 60, endMin: 22 * 60 },
  interleave: false,
  ...over,
});

const mins = (b: Pick<Block, 'start' | 'end'>): number => (toMs(b.end) - toMs(b.start)) / 60_000;
const overlap = (a: Block, b: Block): boolean => toMs(a.start) < toMs(b.end) && toMs(b.start) < toMs(a.end);

// ---------- Generators ----------

const arbScenario = fc
  .record({
    tasks: fc.array(
      fc.record({
        dur: fc.integer({ min: 1, max: 60 }).map((n) => n * 5),
        weight: fc.constantFrom<Task['weight']>(1, 2, 3),
        deadline: fc.option(fc.record({ day: fc.integer({ min: 0, max: 8 }), min: fc.integer({ min: 0, max: 287 }).map((n) => n * 5) }), { nil: undefined }),
        earliest: fc.option(fc.record({ day: fc.integer({ min: 0, max: 4 }), min: fc.integer({ min: 0, max: 287 }).map((n) => n * 5) }), { nil: undefined }),
        splittable: fc.boolean(),
        course: fc.constantFrom('c1', 'c2', 'c3', undefined),
        done: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
      }),
      { minLength: 1, maxLength: 8 },
    ),
    // Fixed blocks on distinct (day, hour) slots so they never overlap one another.
    fixedSlots: fc.uniqueArray(fc.record({ day: fc.integer({ min: 0, max: 6 }), hour: fc.integer({ min: 8, max: 21 }) }), {
      selector: (s) => `${s.day}:${s.hour}`,
      maxLength: 10,
    }),
    pastSlots: fc.uniqueArray(fc.integer({ min: 0, max: 7 }), { maxLength: 4 }),
    released: fc.array(fc.record({ t: fc.nat(), day: fc.integer({ min: 0, max: 6 }), min: fc.integer({ min: 96, max: 250 }).map((n) => n * 5), dur: fc.integer({ min: 5, max: 24 }).map((n) => n * 5) }), { maxLength: 6 }),
    capacity: fc.array(fc.constantFrom(0, 120, 240, 360, 480), { minLength: 7, maxLength: 7 }),
    interleave: fc.boolean(),
  })
  .map((s) => {
    const tasks = s.tasks.map((r, i) =>
      task(`t${i}`, {
        durationMin: r.dur,
        weight: r.weight,
        splittable: r.splittable,
        status: r.done ? 'done' : 'todo',
        ...(r.course ? { courseId: r.course } : {}),
        ...(r.deadline ? { deadline: at(r.deadline.day, r.deadline.min) } : {}),
        ...(r.earliest ? { earliestStart: at(r.earliest.day, r.earliest.min) } : {}),
      }),
    );
    const blocks: Block[] = [];
    s.fixedSlots.forEach((slot, i) => {
      blocks.push(block(`fixed${i}`, at(slot.day, slot.hour * 60), at(slot.day, slot.hour * 60 + 60), { kind: i % 2 ? 'class' : 'study', pinned: true, courseId: 'c1' }));
    });
    s.pastSlots.forEach((h, i) => {
      const t = tasks[i % tasks.length]!;
      blocks.push(block(`past${i}`, at(0, h * 60), at(0, h * 60 + 30), { taskId: t.id, courseId: t.courseId }));
    });
    s.released.forEach((r, i) => {
      const t = tasks[r.t % tasks.length]!;
      blocks.push(block(`rel${i}`, at(r.day, r.min), at(r.day, r.min + r.dur), { taskId: t.id, courseId: t.courseId }));
    });
    return baseInput({
      tasks,
      blocks,
      capacityMinByDay: capacityForDays(MON, 7, s.capacity),
      interleave: s.interleave,
    });
  });

const placedOf = (input: RebalanceInput, out: ReturnType<typeof rebalance>): Block[] => {
  const fixedIds = new Set(
    input.blocks
      .filter((b) => {
        const t = input.tasks.find((x) => x.id === b.taskId);
        return !(!b.pinned && (b.kind === 'study' || b.kind === 'review') && t && t.status === 'todo' && toMs(b.start) >= toMs(input.now));
      })
      .map((b) => b.id),
  );
  return out.blocks.filter((b) => !fixedIds.has(b.id));
};

// ---------- Properties ----------

describe('core/planner rebalance properties', () => {
  it('P-09: placed blocks never overlap each other or fixed blocks', () => {
    fc.assert(
      fc.property(arbScenario, (input) => {
        const out = rebalance(input);
        const placed = placedOf(input, out);
        const fixed = out.blocks.filter((b) => !placed.includes(b));
        for (let i = 0; i < placed.length; i++) {
          for (let j = i + 1; j < placed.length; j++) expect(overlap(placed[i]!, placed[j]!)).toBe(false);
          for (const f of fixed) expect(overlap(placed[i]!, f)).toBe(false);
        }
      }),
    );
  });

  it('P-10: no block ends after its deadline or starts before now / earliestStart', () => {
    fc.assert(
      fc.property(arbScenario, (input) => {
        const out = rebalance(input);
        for (const b of placedOf(input, out)) {
          const t = input.tasks.find((x) => x.id === b.taskId)!;
          if (t.deadline) expect(toMs(b.end)).toBeLessThanOrEqual(toMs(t.deadline));
          if (t.earliestStart) expect(toMs(b.start)).toBeGreaterThanOrEqual(toMs(t.earliestStart));
          expect(toMs(b.start)).toBeGreaterThanOrEqual(toMs(input.now));
        }
      }),
    );
  });

  it('P-11: scheduled plus unscheduled minutes equal the required minutes for every task', () => {
    fc.assert(
      fc.property(arbScenario, (input) => {
        const out = rebalance(input);
        const placed = placedOf(input, out);
        const fixed = out.blocks.filter((b) => !placed.includes(b));
        for (const t of input.tasks.filter((x) => x.status === 'todo')) {
          const covered = fixed.filter((b) => b.taskId === t.id).reduce((s, b) => s + mins(b), 0);
          const requiredMin = Math.max(0, t.durationMin - covered);
          const scheduled = placed.filter((b) => b.taskId === t.id).reduce((s, b) => s + mins(b), 0);
          const left = out.unscheduled.find((u) => u.taskId === t.id)?.remainingMin ?? 0;
          expect(scheduled + left).toBeCloseTo(requiredMin, 6);
        }
      }),
    );
  });

  it('P-12: identical input gives identical output', () => {
    fc.assert(
      fc.property(arbScenario, (input) => {
        expect(rebalance(input)).toEqual(rebalance(structuredClone(input)));
      }),
    );
  });

  it('P-13: pinned blocks are unchanged', () => {
    fc.assert(
      fc.property(arbScenario, (input) => {
        const out = rebalance(input);
        for (const p of input.blocks.filter((b) => b.pinned)) expect(out.blocks).toContainEqual(p);
      }),
    );
  });

  it('P-14: interleaving reaches the minimum possible adjacent same-course pairs', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ course: fc.constantFrom('c1', 'c2', 'c3'), dur: fc.integer({ min: 5, max: 10 }).map((n) => n * 5) }), {
          minLength: 1,
          maxLength: 8,
        }),
        (rows) => {
          // Everything fits on Monday: 14 working hours, generous capacity, no deadlines.
          const tasks = rows.map((r, i) => task(`t${i}`, { durationMin: r.dur, courseId: r.course, weight: 1 }));
          const input = baseInput({
            tasks,
            horizonDays: 1,
            capacityMinByDay: { [MON]: 24 * 60 },
            interleave: true,
          });
          const out = rebalance(input);
          expect(out.unscheduled).toEqual([]);
          const keys = out.blocks.map((b) => b.courseId!);
          expect(countAdjacentSameCourse(out.blocks)).toBe(minAdjacentSameCourse(keys));
        },
      ),
    );
  });
});

// ---------- Examples ----------

describe('core/planner rebalance examples', () => {
  it('moves work off an overloaded day onto earlier days in deadline order', () => {
    const tasks = [
      task('lab', { durationMin: 180, weight: 3, courseId: 'cs201', deadline: at(3, 23 * 60 + 59) }),
      task('review', { durationMin: 120, weight: 2, courseId: 'cs220', deadline: at(3, 10 * 60) }),
    ];
    const blocks = [
      block('b-lab', at(3, 14 * 60), at(3, 17 * 60), { taskId: 'lab', courseId: 'cs201' }),
      block('b-rev', at(3, 8 * 60), at(3, 10 * 60), { taskId: 'review', courseId: 'cs220' }),
      block('exam', at(3, 10 * 60), at(3, 12 * 60), { kind: 'exam', pinned: true, courseId: 'cs220' }),
    ];
    const out = rebalance(baseInput({ tasks, blocks }));
    expect(out.unscheduled).toEqual([]);
    // The review (earlier deadline) is placed first, Monday 08:00.
    const rev = out.blocks.filter((b) => b.taskId === 'review');
    expect(rev[0]!.start).toBe(at(0, 8 * 60));
    // Released IDs are reused, so the diff reports moves.
    expect(out.diff.find((d) => d.blockId === 'b-rev')?.kind).toBe('moved');
    expect(out.blocks.some((b) => b.id === 'exam' && b.start === at(3, 600))).toBe(true);
    // Nothing remains on Thursday except the pinned exam.
    expect(out.blocks.filter((b) => b.start.startsWith(addDays(MON, 3))).map((b) => b.id)).toEqual(['exam']);
  });

  it('respects the target ratio in pass 1 and fills to capacity in pass 2', () => {
    // 360 min capacity, weight 1 → pass 1 cap 0.85 × 6 h = 5.1 h = 305 min.
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 300, weight: 1 })], horizonDays: 1, capacityMinByDay: { [MON]: 360 } }));
    expect(out.blocks.reduce((s, b) => s + mins(b), 0)).toBe(300);
    const out2 = rebalance(baseInput({ tasks: [task('a', { durationMin: 400, weight: 1 })], horizonDays: 1, capacityMinByDay: { [MON]: 360 } }));
    expect(out2.blocks.reduce((s, b) => s + mins(b), 0)).toBe(360);
    expect(out2.unscheduled).toEqual([{ taskId: 'a', remainingMin: 40, reason: 'NO_CAPACITY_IN_HORIZON' }]);
  });

  it('reports DEADLINE_INFEASIBLE when work cannot fit before the deadline', () => {
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 600, deadline: at(0, 12 * 60) })] }));
    expect(out.unscheduled).toEqual([{ taskId: 'a', remainingMin: 360, reason: 'DEADLINE_INFEASIBLE' }]);
  });

  it('reports a deadline already in the past', () => {
    const out = rebalance(baseInput({ tasks: [task('a', { deadline: '2026-10-25T12:00:00.000Z' })] }));
    expect(out.unscheduled[0]?.reason).toBe('DEADLINE_INFEASIBLE');
  });

  it('reports NO_GAP_FOR_UNSPLITTABLE when no single gap is long enough', () => {
    const blocks = [0, 1, 2, 3, 4, 5, 6].flatMap((d) =>
      [10, 13, 16, 19].map((h) => block(`p${d}-${h}`, at(d, h * 60), at(d, h * 60 + 60), { kind: 'class', pinned: true })),
    );
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 150, splittable: false })], blocks }));
    expect(out.unscheduled[0]?.reason).toBe('NO_GAP_FOR_UNSPLITTABLE');
  });

  it('does not move blocks that already started, and counts them as covered', () => {
    const blocks = [block('started', '2026-10-26T07:30:00.000Z', '2026-10-26T08:30:00.000Z', { taskId: 'a' })];
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 90 })], blocks }));
    expect(out.blocks.find((b) => b.id === 'started')).toEqual(blocks[0]);
    const placed = out.blocks.filter((b) => b.id !== 'started');
    expect(placed.reduce((s, b) => s + mins(b), 0)).toBe(30);
    expect(toMs(placed[0]!.start)).toBeGreaterThanOrEqual(toMs('2026-10-26T08:30:00.000Z'));
  });

  it('removes released blocks of tasks that no longer need time', () => {
    const blocks = [
      block('b1', at(1, 600), at(1, 660), { taskId: 'a' }),
      block('b2', at(2, 600), at(2, 660), { taskId: 'a' }),
    ];
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 60 })], blocks }));
    expect(out.diff.map((d) => [d.blockId, d.kind])).toEqual([
      ['b1', 'moved'],
      ['b2', 'removed'],
    ]);
  });

  it('interleaves courses and splits long blocks at 50 minutes', () => {
    const tasks = [
      task('a', { durationMin: 100, courseId: 'c1', weight: 1 }),
      task('b', { durationMin: 100, courseId: 'c2', weight: 1 }),
    ];
    const out = rebalance(baseInput({ tasks, horizonDays: 1, capacityMinByDay: { [MON]: 600 }, interleave: true }));
    expect(out.blocks.map((b) => [b.courseId, mins(b)])).toEqual([
      ['c1', 50],
      ['c2', 50],
      ['c1', 50],
      ['c2', 50],
    ]);
  });

  it('never places blocks in an unsplittable task gap shorter than its duration', () => {
    const blocks = [block('p', at(0, 9 * 60), at(0, 10 * 60), { kind: 'class', pinned: true })];
    const out = rebalance(baseInput({ tasks: [task('a', { durationMin: 90, splittable: false })], blocks }));
    const a = out.blocks.filter((b) => b.taskId === 'a');
    expect(a).toHaveLength(1);
    expect(a[0]!.start).toBe(at(0, 10 * 60));
  });

  it('works in a non-UTC zone across the DST change', () => {
    const NY = 'America/New_York';
    const out = rebalance(
      baseInput({
        now: '2026-10-31T12:00:00.000Z',
        timeZone: NY,
        horizonDays: 3,
        tasks: [task('a', { durationMin: 600, weight: 1 })],
        capacityMinByDay: { '2026-10-31': 0, '2026-11-01': 300, '2026-11-02': 300 },
      }),
    );
    const first = out.blocks[0]!;
    expect(first.start).toBe('2026-11-01T13:00:00.000Z'); // 08:00 EST
    expect(out.blocks.reduce((s, b) => s + mins(b), 0)).toBe(600);
  });
});

describe('core/planner helpers', () => {
  it('computes free gaps', () => {
    expect(freeGaps(0, 100, [{ start: 10, end: 20 }, { start: 15, end: 30 }, { start: 90, end: 120 }])).toEqual([
      { start: 0, end: 10 },
      { start: 30, end: 90 },
    ]);
    expect(freeGaps(10, 10, [])).toEqual([]);
  });

  it('computes the minimum adjacent same-course count', () => {
    expect(minAdjacentSameCourse(['a', 'a', 'a', 'b'])).toBe(1);
    expect(minAdjacentSameCourse(['a', 'b', 'a', 'b'])).toBe(0);
    expect(minAdjacentSameCourse([])).toBe(0);
  });
});
