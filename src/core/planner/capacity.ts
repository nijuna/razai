import type { DayKey } from '../types';
import { addDays, weekdayOf } from '../time';
import { DEFAULT_CAPACITY_MIN } from '../load/constants';

/** Expand per-weekday capacity (Sunday..Saturday) into a per-day map. */
export function capacityForDays(
  firstDay: DayKey,
  count: number,
  capacityMinByWeekday: readonly number[],
): Record<DayKey, number> {
  const out: Record<DayKey, number> = {};
  for (let i = 0; i < count; i++) {
    const day = addDays(firstDay, i);
    out[day] = capacityMinByWeekday[weekdayOf(day)] ?? DEFAULT_CAPACITY_MIN;
  }
  return out;
}
