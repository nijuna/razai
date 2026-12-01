/**
 * Load-aware leisure scheduling (design §5.11, requirement V3.2).
 *
 * - Defer: heavy, unpinned leisure on a HIGH or OVERLOAD day moves to the
 *   nearest later weekend day with acceptable load, falling back to a LIGHT
 *   weekday, within 14 days. Otherwise it stays and is reported.
 * - Protect: a pinned live match is never moved and reduces its day's
 *   focused-work capacity by its duration plus a 30-minute buffer.
 * - Unlock: completed focus sessions unlock Recovery Breaks.
 */
import type { Block, CapacityAdjustment, DayKey, FocusSession, ID, ISO, RecoveryItem } from '../types';
import type { DailyLoad, LoadBand } from '../load';
import { MINUTE_MS, addDays, diffDays, toDayKey, toISO, toMs, weekdayOf, zonedTimeToMs, minuteOfDay } from '../time';

export const DEFER_HORIZON_DAYS = 14;
export const LIVE_MATCH_BUFFER_MIN = 30;
export const DEFAULT_LIVE_MATCH_MIN = 120;
const SLOT_STEP_MIN = 30;
/** Latest wall-clock end for a recovery block (midnight). */
const DAY_END_MIN = 24 * 60;
const WEEKEND_WINDOW_START = 10 * 60;
const WEEKDAY_WINDOW_START = 17 * 60;

const DEFER_BANDS: ReadonlySet<LoadBand> = new Set(['HIGH', 'OVERLOAD']);

export const isWeekend = (day: DayKey): boolean => {
  const wd = weekdayOf(day);
  return wd === 0 || wd === 6;
};

/** Weekday capacity minus any adjustments for that day, never below zero. */
export function effectiveCapacityMin(day: DayKey, capacityMinByWeekday: readonly number[], adjustments: readonly Pick<CapacityAdjustment, 'day' | 'minutes'>[]): number {
  const base = capacityMinByWeekday[weekdayOf(day)] ?? 0;
  const cut = adjustments.filter((a) => a.day === day).reduce((s, a) => s + a.minutes, 0);
  return Math.max(0, base - cut);
}

export const isLiveMatch = (item: Pick<RecoveryItem, 'kind' | 'liveAt'>): boolean => item.kind === 'sport' && item.liveAt !== undefined;

export interface LeisureMove {
  blockId: ID;
  from: { start: ISO; end: ISO };
  to: { start: ISO; end: ISO };
  fromDay: DayKey;
  toDay: DayKey;
  reason: LoadBand;
}

export interface LeisureProposal {
  moves: LeisureMove[];
  /** Heavy leisure on a HIGH/OVERLOAD day with no recovery slot in the horizon. */
  unplaced: { blockId: ID; day: DayKey; reason: 'NO_RECOVERY_SLOT' }[];
  /** Blocks for pinned live matches; never moved. */
  protected: ID[];
  /** Minutes to remove from each day's capacity for pinned live matches. */
  capacityReductions: Record<DayKey, number>;
}

export interface PlanLeisureInput {
  /** Load for every day that may be a source or a target (today through the horizon). */
  days: readonly DailyLoad[];
  blocks: readonly Block[];
  items: readonly RecoveryItem[];
  now: ISO;
  timeZone: string;
  /** Only consider deferring blocks on these days (all days when omitted). */
  onlyDays?: readonly DayKey[];
}

const overlaps = (a: { s: number; e: number }, b: { s: number; e: number }) => a.s < b.e && b.s < a.e;

export function planLeisure(input: PlanLeisureInput): LeisureProposal {
  const { blocks, items, timeZone } = input;
  const nowMs = toMs(input.now);
  const byDay = new Map(input.days.map((d) => [d.day, d]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const only = input.onlyDays ? new Set(input.onlyDays) : null;

  // Protect pinned live matches.
  const protectedIds: ID[] = [];
  const capacityReductions: Record<DayKey, number> = {};
  for (const b of blocks) {
    const item = b.recoveryItemId ? itemById.get(b.recoveryItemId) : undefined;
    if (b.kind !== 'leisure' || !item || !item.pinned || !isLiveMatch(item)) continue;
    protectedIds.push(b.id);
    const day = toDayKey(b.start, timeZone);
    const minutes = Math.round((toMs(b.end) - toMs(b.start)) / MINUTE_MS) + LIVE_MATCH_BUFFER_MIN;
    capacityReductions[day] = (capacityReductions[day] ?? 0) + minutes;
  }
  const protectedSet = new Set(protectedIds);

  // Occupied intervals, updated as moves are planned.
  const busy = blocks.map((b) => ({ id: b.id, s: toMs(b.start), e: toMs(b.end) }));

  const candidates = blocks
    .filter((b) => {
      if (b.kind !== 'leisure' || b.pinned || protectedSet.has(b.id)) return false;
      const item = b.recoveryItemId ? itemById.get(b.recoveryItemId) : undefined;
      if (!item || item.intensity !== 'heavy' || item.pinned) return false;
      if (toMs(b.start) < nowMs) return false;
      const day = toDayKey(b.start, timeZone);
      if (only && !only.has(day)) return false;
      const load = byDay.get(day);
      return !!load && DEFER_BANDS.has(load.band);
    })
    .sort((a, b) => toMs(a.start) - toMs(b.start) || (a.id < b.id ? -1 : 1));

  const moves: LeisureMove[] = [];
  const unplaced: LeisureProposal['unplaced'] = [];
  for (const b of candidates) {
    const fromDay = toDayKey(b.start, timeZone);
    const durMin = Math.round((toMs(b.end) - toMs(b.start)) / MINUTE_MS);
    const origMin = minuteOfDay(toMs(b.start), timeZone);
    const later = Array.from({ length: DEFER_HORIZON_DAYS }, (_, i) => addDays(fromDay, i + 1)).filter((d) => byDay.has(d));
    const eligible = (d: DayKey): boolean => {
      const band = byDay.get(d)!.band;
      return isWeekend(d) ? band === 'LIGHT' || band === 'BALANCED' : band === 'LIGHT';
    };
    // Weekend recovery slots first, then LIGHT weekdays, each nearest first.
    const order = [...later.filter((d) => isWeekend(d) && eligible(d)), ...later.filter((d) => !isWeekend(d) && eligible(d))];
    let placed: { s: number; e: number; day: DayKey } | null = null;
    for (const day of order) {
      const windowStart = isWeekend(day) ? WEEKEND_WINDOW_START : WEEKDAY_WINDOW_START;
      const starts = [origMin];
      for (let m = windowStart; m + durMin <= DAY_END_MIN; m += SLOT_STEP_MIN) if (m !== origMin) starts.push(m);
      for (const m of starts) {
        if (m < windowStart || m + durMin > DAY_END_MIN) continue;
        const s = zonedTimeToMs(day, m, timeZone);
        const e = s + durMin * MINUTE_MS;
        if (s < nowMs || toDayKey(e - 1, timeZone) !== day) continue;
        if (busy.some((x) => x.id !== b.id && overlaps({ s, e }, x))) continue;
        placed = { s, e, day };
        break;
      }
      if (placed) break;
    }
    if (!placed) {
      unplaced.push({ blockId: b.id, day: fromDay, reason: 'NO_RECOVERY_SLOT' });
      continue;
    }
    const slot = busy.find((x) => x.id === b.id)!;
    slot.s = placed.s;
    slot.e = placed.e;
    moves.push({
      blockId: b.id,
      from: { start: b.start, end: b.end },
      to: { start: toISO(placed.s), end: toISO(placed.e) },
      fromDay,
      toDay: placed.day,
      reason: byDay.get(fromDay)!.band,
    });
  }
  return { moves, unplaced, protected: protectedIds.sort(), capacityReductions };
}

// ---------- Recovery Breaks ----------

export const BREAK_SESSIONS = 2;
export const SHORT_BREAK_MIN = 15;
export const LONG_BREAK_MIN = 30;

export interface UnlockedBreak {
  index: number;
  minutes: number;
  sessionIds: ID[];
}

/**
 * Every two completed focus sessions on a day unlock one Recovery Break:
 * 15 minutes, or 30 minutes when the pair used the 50/10 preset.
 */
export function breakUnlocks(sessions: readonly FocusSession[], day: DayKey, timeZone: string): { unlocked: number; minutes: number; breaks: UnlockedBreak[] } {
  const done = sessions
    .filter((s) => s.completed && toDayKey(s.endedAt ?? s.startedAt, timeZone) === day)
    .sort((a, b) => toMs(a.startedAt) - toMs(b.startedAt) || (a.id < b.id ? -1 : 1));
  const breaks: UnlockedBreak[] = [];
  for (let i = 0; i + BREAK_SESSIONS <= done.length; i += BREAK_SESSIONS) {
    const pair = done.slice(i, i + BREAK_SESSIONS);
    breaks.push({ index: breaks.length, minutes: pair.every((s) => s.plannedMin === 50) ? LONG_BREAK_MIN : SHORT_BREAK_MIN, sessionIds: pair.map((s) => s.id) });
  }
  return { unlocked: breaks.length, minutes: breaks.reduce((s, b) => s + b.minutes, 0), breaks };
}

/** Days from `a` to `b`, re-exported for rule summaries. */
export const daysBetween = diffDays;
