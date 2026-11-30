/**
 * Deterministic Auto-Rebalancer: Earliest Deadline First with daily capacity
 * bin-packing, plus an optional interleaving pass (design §5.3, V1.3).
 *
 * The result is a proposal. Callers show `diff` and persist only on Apply.
 */
import type { Assessment, Block, DayKey, ID, ISO, Task } from '../types';
import {
  MINUTE_MS,
  addDays,
  diffDays,
  toDayKey,
  toISO,
  toMs,
  zonedTimeToMs,
} from '../time';
import {
  WEIGHT_MULTIPLIER,
  computeDailyLoad,
  switchingCost,
  type TaskLookup,
} from '../load';

export const DEFAULT_MIN_CHUNK_MIN = 25;
export const DEFAULT_TARGET_RATIO = 0.85;
export const INTERLEAVE_MAX_BLOCK_MIN = 50;
const GRID_MIN = 5;

export type UnscheduledReason = 'DEADLINE_INFEASIBLE' | 'NO_CAPACITY_IN_HORIZON' | 'NO_GAP_FOR_UNSPLITTABLE';

export interface RebalanceInput {
  now: ISO;
  timeZone: string;
  horizonDays: number;
  tasks: readonly Task[];
  blocks: readonly Block[];
  /** Used for the deadline-pressure term, so ratios match the Planner's CLI badges. */
  assessments?: readonly Assessment[];
  capacityMinByDay: Readonly<Record<DayKey, number>>;
  workingHours: { startMin: number; endMin: number };
  minChunkMin?: number;
  targetRatio?: number;
  interleave: boolean;
}

export interface BlockDiff {
  kind: 'added' | 'moved' | 'removed';
  blockId: ID;
  taskId?: ID;
  from?: { start: ISO; end: ISO };
  to?: { start: ISO; end: ISO };
}

export interface UnscheduledTask {
  taskId: ID;
  remainingMin: number;
  reason: UnscheduledReason;
}

export interface RebalanceResult {
  /** Full block list after rebalancing: fixed blocks plus newly placed blocks. */
  blocks: Block[];
  diff: BlockDiff[];
  unscheduled: UnscheduledTask[];
}

interface Interval {
  start: number;
  end: number;
}

interface DayState {
  day: DayKey;
  windowStart: number;
  windowEnd: number;
  capacityMin: number;
  fixed: Block[];
  placed: Block[];
}

const MOVABLE_KINDS: ReadonlySet<Block['kind']> = new Set(['study', 'review']);

const ceilToGrid = (ms: number): number => Math.ceil(ms / (GRID_MIN * MINUTE_MS)) * GRID_MIN * MINUTE_MS;
const floorToGrid = (min: number): number => Math.floor(min / GRID_MIN + 1e-9) * GRID_MIN;

function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Free sub-intervals of `[lo, hi)` not covered by `busy`. */
export function freeGaps(lo: number, hi: number, busy: readonly Interval[]): Interval[] {
  if (!(hi > lo)) return [];
  const sorted = busy
    .filter((b) => b.end > lo && b.start < hi)
    .map((b) => ({ start: Math.max(lo, b.start), end: Math.min(hi, b.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const gaps: Interval[] = [];
  let cursor = lo;
  for (const b of sorted) {
    if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < hi) gaps.push({ start: cursor, end: hi });
  return gaps;
}

const intervalOf = (b: Pick<Block, 'start' | 'end'>): Interval => ({ start: toMs(b.start), end: toMs(b.end) });
const lenMin = (i: Interval): number => (i.end - i.start) / MINUTE_MS;

function compareTasks(a: Task, b: Task): number {
  const da = a.deadline ? toMs(a.deadline) : Number.POSITIVE_INFINITY;
  const db = b.deadline ? toMs(b.deadline) : Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  if (a.weight !== b.weight) return b.weight - a.weight;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function rebalance(input: RebalanceInput): RebalanceResult {
  const {
    timeZone,
    horizonDays,
    capacityMinByDay,
    workingHours,
    interleave,
    assessments = [],
  } = input;
  const minChunk = input.minChunkMin ?? DEFAULT_MIN_CHUNK_MIN;
  const targetRatio = input.targetRatio ?? DEFAULT_TARGET_RATIO;
  const nowMs = toMs(input.now);
  const startMs = ceilToGrid(nowMs);
  const today = toDayKey(nowMs, timeZone);
  const horizonEnd = addDays(today, Math.max(1, horizonDays) - 1);

  const taskById = new Map<ID, Task>(input.tasks.map((t) => [t.id, t]));
  const taskLookup: TaskLookup = taskById;

  // 1. Split blocks into fixed and released (movable) sets.
  const fixed: Block[] = [];
  const released: Block[] = [];
  for (const b of input.blocks) {
    const t = b.taskId ? taskById.get(b.taskId) : undefined;
    const movable = !b.pinned && MOVABLE_KINDS.has(b.kind) && t !== undefined && t.status === 'todo' && toMs(b.start) >= nowMs;
    (movable ? released : fixed).push(b);
  }

  // 2. Remaining work per task, after minutes already covered by fixed blocks.
  const covered = new Map<ID, number>();
  for (const b of fixed) {
    if (!b.taskId) continue;
    covered.set(b.taskId, (covered.get(b.taskId) ?? 0) + lenMin(intervalOf(b)));
  }
  const work = input.tasks
    .filter((t) => t.status === 'todo')
    .map((t) => ({ task: t, remaining: Math.max(0, t.durationMin - (covered.get(t.id) ?? 0)) }))
    .filter((w) => w.remaining > 0)
    .sort((a, b) => compareTasks(a.task, b.task));

  // Day states across the horizon.
  const days = new Map<DayKey, DayState>();
  for (let i = 0; i <= diffDays(today, horizonEnd); i++) {
    const day = addDays(today, i);
    days.set(day, {
      day,
      windowStart: zonedTimeToMs(day, workingHours.startMin, timeZone),
      windowEnd: zonedTimeToMs(day, workingHours.endMin, timeZone),
      capacityMin: capacityMinByDay[day] ?? 0,
      fixed: [],
      placed: [],
    });
  }
  const fixedIntervals = fixed.map(intervalOf);
  for (const b of fixed) {
    const iv = intervalOf(b);
    for (const ds of days.values()) {
      // Assign to every day the block touches; computeDailyLoad clips per day.
      if (iv.start < zonedTimeToMs(addDays(ds.day, 1), 0, timeZone) && iv.end > zonedTimeToMs(ds.day, 0, timeZone)) {
        ds.fixed.push(b);
      }
    }
  }
  const allPlaced: Block[] = [];

  const dayScore = (ds: DayState, extra: Block[] = []) =>
    computeDailyLoad({
      day: ds.day,
      blocks: [...ds.fixed, ...ds.placed, ...extra],
      tasks: taskLookup,
      assessments,
      capacityMin: ds.capacityMin,
      timeZone,
    });

  /** Minutes of `task` that fit on `ds` without the load ratio exceeding `cap`. */
  const loadBudgetMin = (ds: DayState, task: Task, cap: number): number => {
    if (ds.capacityMin <= 0) return 0;
    const base = dayScore(ds);
    const n = base.breakdown.courseIds.length;
    const addsCourse = task.courseId !== undefined && !base.breakdown.courseIds.includes(task.courseId);
    const switchDelta = addsCourse ? switchingCost(n + 1) - switchingCost(n) : 0;
    const budgetScore = cap * (ds.capacityMin / 60) - base.score - switchDelta;
    if (budgetScore <= 0) return 0;
    return floorToGrid((budgetScore / WEIGHT_MULTIPLIER[task.weight]) * 60);
  };

  const windowFor = (ds: DayState, task: Task): Interval => {
    let lo = Math.max(ds.windowStart, startMs);
    if (task.earliestStart) lo = Math.max(lo, ceilToGrid(toMs(task.earliestStart)));
    let hi = ds.windowEnd;
    if (task.deadline) hi = Math.min(hi, toMs(task.deadline));
    return { start: lo, end: hi };
  };

  const busyFor = (ds: DayState): Interval[] => [...fixedIntervals, ...ds.placed.map(intervalOf)];

  const candidateDays = (task: Task): DayState[] => {
    let first = today;
    if (task.earliestStart) {
      const d = toDayKey(task.earliestStart, timeZone);
      if (diffDays(first, d) > 0) first = d;
    }
    let last = horizonEnd;
    if (task.deadline) {
      const d = toDayKey(toMs(task.deadline) - 1, timeZone);
      if (diffDays(d, last) > 0) last = d;
    }
    const out: DayState[] = [];
    for (let d = first; diffDays(d, last) >= 0; d = addDays(d, 1)) {
      const ds = days.get(d);
      if (ds) out.push(ds);
    }
    return out;
  };

  const chunkCount = new Map<ID, number>();
  const newBlock = (task: Task, start: number, minutes: number): Block => {
    const n = chunkCount.get(task.id) ?? 0;
    chunkCount.set(task.id, n + 1);
    return {
      id: `__chunk:${task.id}:${n}`,
      kind: task.source === 'fsrs' ? 'review' : 'study',
      title: task.title,
      start: toISO(start),
      end: toISO(start + minutes * MINUTE_MS),
      taskId: task.id,
      ...(task.courseId !== undefined ? { courseId: task.courseId } : {}),
      pinned: false,
      origin: 'rebalancer',
      createdAt: input.now,
      updatedAt: input.now,
    };
  };

  // 3-5. Two placement passes.
  const place = (cap: number): void => {
    for (const w of work) {
      if (w.remaining <= 0) continue;
      const task = w.task;
      for (const ds of candidateDays(task)) {
        while (w.remaining > 0) {
          const budget = loadBudgetMin(ds, task, cap);
          if (budget <= 0) break;
          const win = windowFor(ds, task);
          const gaps = freeGaps(win.start, win.end, busyFor(ds));
          let chosen: { start: number; minutes: number } | undefined;
          for (const g of gaps) {
            const gapMin = Math.floor(lenMin(g) + 1e-9);
            if (!task.splittable) {
              if (gapMin >= w.remaining && budget >= w.remaining) chosen = { start: g.start, minutes: w.remaining };
            } else {
              let chunk = Math.min(w.remaining, gapMin, budget);
              if (chunk < Math.min(minChunk, w.remaining)) continue;
              const rest = w.remaining - chunk;
              if (rest > 0 && rest < minChunk && chunk - (minChunk - rest) >= minChunk) chunk -= minChunk - rest;
              chosen = { start: g.start, minutes: chunk };
            }
            if (chosen) break;
          }
          if (!chosen) break;
          const b = newBlock(task, chosen.start, chosen.minutes);
          ds.placed.push(b);
          allPlaced.push(b);
          w.remaining -= chosen.minutes;
        }
        if (w.remaining <= 0) break;
      }
    }
  };
  place(targetRatio);
  place(1.0);

  // 6. Unscheduled work with reasons.
  const unscheduled: UnscheduledTask[] = [];
  for (const w of work) {
    if (w.remaining <= 0) continue;
    const task = w.task;
    const cands = candidateDays(task);
    let reason: UnscheduledReason;
    const hasLongGap = cands.some((ds) => {
      const win = windowFor(ds, task);
      return freeGaps(win.start, win.end, fixedIntervals).some((g) => lenMin(g) >= w.remaining);
    });
    const deadlineInHorizon = task.deadline !== undefined && diffDays(toDayKey(toMs(task.deadline) - 1, timeZone), horizonEnd) >= 0;
    if (!task.splittable && !hasLongGap) reason = 'NO_GAP_FOR_UNSPLITTABLE';
    else if (deadlineInHorizon) reason = 'DEADLINE_INFEASIBLE';
    else reason = 'NO_CAPACITY_IN_HORIZON';
    unscheduled.push({ taskId: task.id, remainingMin: w.remaining, reason });
  }

  // 7. Interleave within each day.
  if (interleave) {
    for (const ds of days.values()) {
      const next = interleaveDay(ds, {
        startMs,
        fixedIntervals,
        taskById,
        minChunk,
      });
      if (next) {
        for (const b of ds.placed) allPlaced.splice(allPlaced.indexOf(b), 1);
        ds.placed = next;
        allPlaced.push(...next);
      }
    }
  }

  // Reuse released block IDs per task so the diff reports moves, not churn.
  const finalPlaced = assignIds(allPlaced, released, new Set(fixed.map((b) => b.id)), input.now);
  const blocks = [...fixed, ...finalPlaced].sort(
    (a, b) => toMs(a.start) - toMs(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  return { blocks, diff: computeDiff(released, finalPlaced), unscheduled };
}

function assignIds(placed: Block[], released: Block[], reserved: Set<ID>, now: ISO): Block[] {
  const byTask = new Map<ID, Block[]>();
  for (const b of released) {
    const list = byTask.get(b.taskId!) ?? [];
    list.push(b);
    byTask.set(b.taskId!, list);
  }
  for (const list of byTask.values()) list.sort((a, b) => toMs(a.start) - toMs(b.start) || (a.id < b.id ? -1 : 1));

  const sortedPlaced = [...placed].sort(
    (a, b) => (a.taskId! < b.taskId! ? -1 : a.taskId! > b.taskId! ? 1 : 0) || toMs(a.start) - toMs(b.start),
  );
  const used = new Set<ID>(reserved);
  const counters = new Map<ID, number>();
  const out: Block[] = [];
  for (const b of sortedPlaced) {
    const pool = byTask.get(b.taskId!);
    const reuse = pool?.shift();
    if (reuse) {
      used.add(reuse.id);
      const unchanged = reuse.start === b.start && reuse.end === b.end;
      out.push({
        ...reuse,
        start: b.start,
        end: b.end,
        title: reuse.title ?? b.title,
        origin: unchanged ? reuse.origin : 'rebalancer',
        updatedAt: unchanged ? reuse.updatedAt : now,
      } as Block);
      continue;
    }
    let n = counters.get(b.taskId!) ?? 1;
    let id = `rb-${b.taskId}-${n}`;
    while (used.has(id) || released.some((r) => r.id === id)) id = `rb-${b.taskId}-${++n}`;
    counters.set(b.taskId!, n + 1);
    used.add(id);
    out.push({ ...b, id });
  }
  return out;
}

function computeDiff(released: Block[], placed: Block[]): BlockDiff[] {
  const diff: BlockDiff[] = [];
  const placedById = new Map(placed.map((b) => [b.id, b]));
  const releasedIds = new Set(released.map((b) => b.id));
  for (const r of released) {
    const p = placedById.get(r.id);
    const base = { blockId: r.id, ...(r.taskId !== undefined ? { taskId: r.taskId } : {}) };
    if (!p) diff.push({ kind: 'removed', ...base, from: { start: r.start, end: r.end } });
    else if (p.start !== r.start || p.end !== r.end) {
      diff.push({ kind: 'moved', ...base, from: { start: r.start, end: r.end }, to: { start: p.start, end: p.end } });
    }
  }
  for (const p of placed) {
    if (releasedIds.has(p.id)) continue;
    diff.push({ kind: 'added', blockId: p.id, ...(p.taskId !== undefined ? { taskId: p.taskId } : {}), to: { start: p.start, end: p.end } });
  }
  return diff.sort((a, b) => {
    const ta = toMs((a.to ?? a.from)!.start);
    const tb = toMs((b.to ?? b.from)!.start);
    return ta - tb || (a.blockId < b.blockId ? -1 : 1);
  });
}

interface InterleaveCtx {
  startMs: number;
  fixedIntervals: Interval[];
  taskById: Map<ID, Task>;
  minChunk: number;
}

const courseKey = (b: Block): string => b.courseId ?? `task:${b.taskId}`;

/** Minimum achievable adjacent same-course pairs for a multiset of courses. */
export function minAdjacentSameCourse(keys: readonly string[]): number {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  return Math.max(0, max - (keys.length - max) - 1);
}

export function countAdjacentSameCourse(blocks: readonly Pick<Block, 'courseId' | 'taskId' | 'start'>[]): number {
  const sorted = [...blocks].sort((a, b) => toMs(a.start) - toMs(b.start));
  let n = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (courseKey(sorted[i] as Block) === courseKey(sorted[i - 1] as Block)) n++;
  }
  return n;
}

/**
 * Split long splittable blocks at 50 minutes, reorder pieces so adjacent pieces
 * differ in course where possible, and repack them into the day's free time.
 * Returns `undefined` (keep the original layout) if the repacked layout would
 * violate a deadline or does not fit.
 */
function interleaveDay(ds: DayState, ctx: InterleaveCtx): Block[] | undefined {
  if (ds.placed.length === 0) return undefined;

  // Split pieces longer than 50 minutes, never leaving a piece under minChunk.
  const pieces: Block[] = [];
  for (const b of [...ds.placed].sort((x, y) => toMs(x.start) - toMs(y.start))) {
    const task = ctx.taskById.get(b.taskId!)!;
    let rem = lenMin(intervalOf(b));
    if (!task.splittable || rem <= INTERLEAVE_MAX_BLOCK_MIN) {
      pieces.push(b);
      continue;
    }
    let k = 0;
    let cursor = toMs(b.start);
    while (rem > 0) {
      let take: number;
      if (rem <= INTERLEAVE_MAX_BLOCK_MIN) take = rem;
      else if (rem - INTERLEAVE_MAX_BLOCK_MIN >= ctx.minChunk) take = INTERLEAVE_MAX_BLOCK_MIN;
      else take = rem - ctx.minChunk;
      pieces.push({ ...b, id: k === 0 ? b.id : `${b.id}~${k}`, start: toISO(cursor), end: toISO(cursor + take * MINUTE_MS) });
      cursor += take * MINUTE_MS;
      rem -= take;
      k++;
    }
  }

  // Greedy: pick the course with the most remaining pieces that differs from the last.
  const deadlineOf = (b: Block): number => {
    const t = ctx.taskById.get(b.taskId!);
    return t?.deadline ? toMs(t.deadline) : Number.POSITIVE_INFINITY;
  };
  const queues = new Map<string, Block[]>();
  for (const p of pieces) {
    const q = queues.get(courseKey(p)) ?? [];
    q.push(p);
    queues.set(courseKey(p), q);
  }
  for (const q of queues.values()) q.sort((a, b) => deadlineOf(a) - deadlineOf(b) || toMs(a.start) - toMs(b.start));
  const order: Block[] = [];
  let last: string | undefined;
  while (order.length < pieces.length) {
    const candidates = [...queues.entries()].filter(([, q]) => q.length > 0);
    const pickFrom = candidates.filter(([k]) => k !== last);
    const pool = pickFrom.length > 0 ? pickFrom : candidates;
    pool.sort(
      ([ka, qa], [kb, qb]) => qb.length - qa.length || deadlineOf(qa[0]!) - deadlineOf(qb[0]!) || (ka < kb ? -1 : 1),
    );
    const [key, q] = pool[0]!;
    order.push(q.shift()!);
    last = key;
  }

  // Repack sequentially into the day's free time.
  const lo = Math.max(ds.windowStart, ctx.startMs);
  const gaps = freeGaps(lo, ds.windowEnd, ctx.fixedIntervals);
  const out: Block[] = [];
  let cursor = lo;
  for (const p of order) {
    const minutes = lenMin(intervalOf(p));
    const gap = gaps.find((g) => Math.max(g.start, cursor) + minutes * MINUTE_MS <= g.end);
    if (!gap) return undefined;
    const start = Math.max(gap.start, cursor);
    const end = start + minutes * MINUTE_MS;
    const task = ctx.taskById.get(p.taskId!)!;
    if (task.deadline && end > toMs(task.deadline)) return undefined;
    if (task.earliestStart && start < toMs(task.earliestStart)) return undefined;
    out.push({ ...p, start: toISO(start), end: toISO(end) });
    cursor = end;
  }
  // Guard: never overlap anything fixed.
  if (out.some((b) => ctx.fixedIntervals.some((f) => overlaps(intervalOf(b), f)))) return undefined;
  return out;
}
