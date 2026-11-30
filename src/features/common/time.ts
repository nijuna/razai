/** Display and form-conversion helpers in the workspace time zone. */
import type { DayKey, ISO } from '@core/types';
import { formatDayKey, parseDayKey, toMs, weekdayOf, zonedParts, zonedTimeToMs } from '@core/time';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** `HH:MM` wall time. */
export function formatTime(instant: ISO | number, timeZone: string): string {
  const p = zonedParts(toMs(instant), timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** `Thu 29 Oct`. */
export function formatDay(day: DayKey): string {
  const { month, day: d } = parseDayKey(day);
  return `${WEEKDAYS[weekdayOf(day)]} ${d} ${MONTHS[month - 1]}`;
}

/** `Thu 29 Oct, 17:00`. */
export function formatDateTime(instant: ISO | number, timeZone: string): string {
  const p = zonedParts(toMs(instant), timeZone);
  return `${formatDay(formatDayKey(p.year, p.month, p.day))}, ${pad(p.hour)}:${pad(p.minute)}`;
}

/** Value for `<input type="datetime-local">`. */
export function toDateTimeLocal(instant: ISO | undefined, timeZone: string): string {
  if (!instant) return '';
  const p = zonedParts(toMs(instant), timeZone);
  return `${formatDayKey(p.year, p.month, p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export function fromDateTimeLocal(value: string, timeZone: string): ISO | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return undefined;
  return new Date(zonedTimeToMs(m[1]!, Number(m[2]) * 60 + Number(m[3]), timeZone)).toISOString();
}

/** `HH:MM` ↔ minutes after midnight. */
export const minutesToHHMM = (min: number): string => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export function hhmmToMinutes(value: string): number | undefined {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export const formatPct = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}%`;

export const formatMinutes = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
};

export const newId = (): string => crypto.randomUUID();
