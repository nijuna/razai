/**
 * Cognitive Load Index (design §5.2, requirement V1.3).
 */
import type { Assessment, Block, DayKey, ID, Task } from '../types';
import { HOUR_MS, addDays, diffDays, splitByLocalDay, toDayKey, toMs } from '../time';
import {
  BAND_THRESHOLDS,
  CLASS_MULTIPLIER,
  DEFAULT_STUDY_WEIGHT,
  EXAM_MULTIPLIER,
  PRESSURE_HOURS,
  PRESSURE_WINDOW_DAYS,
  SWITCHING_COST_PER_COURSE,
  SWITCHING_FREE_COURSES,
  WEIGHT_MULTIPLIER,
} from './constants';

export * from './constants';

export type LoadBand = 'LIGHT' | 'BALANCED' | 'HIGH' | 'OVERLOAD';
export const LOAD_BANDS: readonly LoadBand[] = ['LIGHT', 'BALANCED', 'HIGH', 'OVERLOAD'];

export interface LoadBreakdown {
  effort: number;
  pressure: number;
  switching: number;
  courseIds: ID[];
  /** Scheduled minutes on this day by block kind (all kinds, including leisure). */
  minutesByKind: Partial<Record<Block['kind'], number>>;
}

export interface DailyLoad {
  day: DayKey;
  score: number;
  ratio: number;
  band: LoadBand;
  capacityMin: number;
  breakdown: LoadBreakdown;
}

export type TaskLookup = ReadonlyMap<ID, Pick<Task, 'weight'>> | Readonly<Record<ID, Pick<Task, 'weight'>>>;

export interface DailyLoadInput {
  day: DayKey;
  blocks: readonly Block[];
  tasks: TaskLookup;
  assessments: readonly Assessment[];
  capacityMin: number;
  timeZone: string;
}

function lookupTask(tasks: TaskLookup, id: ID | undefined): Pick<Task, 'weight'> | undefined {
  if (!id) return undefined;
  return tasks instanceof Map ? tasks.get(id) : (tasks as Record<ID, Pick<Task, 'weight'>>)[id];
}

/** Effort multiplier per hour for a block, or 0 for recovery time. */
export function blockMultiplier(block: Pick<Block, 'kind' | 'taskId'>, tasks: TaskLookup): number {
  switch (block.kind) {
    case 'study':
    case 'review': {
      const t = lookupTask(tasks, block.taskId);
      const fallback = block.kind === 'review' ? 1 : DEFAULT_STUDY_WEIGHT;
      return WEIGHT_MULTIPLIER[t?.weight ?? fallback];
    }
    case 'class':
      return CLASS_MULTIPLIER;
    case 'exam':
      return EXAM_MULTIPLIER;
    case 'leisure':
    case 'break':
      return 0;
  }
}

export function bandForRatio(ratio: number): LoadBand {
  if (ratio < BAND_THRESHOLDS.light) return 'LIGHT';
  if (ratio < BAND_THRESHOLDS.balanced) return 'BALANCED';
  if (ratio < BAND_THRESHOLDS.high) return 'HIGH';
  return 'OVERLOAD';
}

export function ratioFor(score: number, capacityMin: number): number {
  if (capacityMin > 0) return score / (capacityMin / 60);
  return score > 0 ? Number.POSITIVE_INFINITY : 0;
}

/** Deadline pressure on `day` from assessments due within the following window. */
export function deadlinePressure(day: DayKey, assessments: readonly Assessment[], timeZone: string): number {
  let pressure = 0;
  for (const a of assessments) {
    if (!a.dueAt || a.scorePct !== undefined) continue;
    const daysUntil = diffDays(day, toDayKey(a.dueAt, timeZone));
    if (daysUntil <= 0 || daysUntil > PRESSURE_WINDOW_DAYS) continue;
    pressure += (a.weightPct / 100) * (1 - daysUntil / PRESSURE_WINDOW_DAYS) * PRESSURE_HOURS;
  }
  return pressure;
}

export function switchingCost(distinctCourses: number): number {
  return Math.max(0, distinctCourses - SWITCHING_FREE_COURSES) * SWITCHING_COST_PER_COURSE;
}

export function computeDailyLoad(input: DailyLoadInput): DailyLoad {
  const { day, blocks, tasks, assessments, capacityMin, timeZone } = input;
  let effort = 0;
  const courses = new Set<ID>();
  const minutesByKind: LoadBreakdown['minutesByKind'] = {};
  for (const b of blocks) {
    const slice = splitByLocalDay(toMs(b.start), toMs(b.end), timeZone).find((s) => s.day === day);
    if (!slice) continue;
    const hours = (slice.endMs - slice.startMs) / HOUR_MS;
    minutesByKind[b.kind] = (minutesByKind[b.kind] ?? 0) + hours * 60;
    const m = blockMultiplier(b, tasks);
    effort += hours * m;
    if (m > 0 && b.courseId) courses.add(b.courseId);
  }
  const pressure = deadlinePressure(day, assessments, timeZone);
  const switching = switchingCost(courses.size);
  const score = effort + pressure + switching;
  const ratio = ratioFor(score, capacityMin);
  return {
    day,
    score,
    ratio,
    band: bandForRatio(ratio),
    capacityMin,
    breakdown: { effort, pressure, switching, courseIds: [...courses].sort(), minutesByKind },
  };
}

export interface WeekLoadInput extends Omit<DailyLoadInput, 'day' | 'capacityMin'> {
  firstDay: DayKey;
  days: number;
  capacityMinForDay: (day: DayKey) => number;
}

export function computeWeekLoad(input: WeekLoadInput): DailyLoad[] {
  const out: DailyLoad[] = [];
  for (let i = 0; i < input.days; i++) {
    const day = addDays(input.firstDay, i);
    out.push(computeDailyLoad({ ...input, day, capacityMin: input.capacityMinForDay(day) }));
  }
  return out;
}
