/**
 * Time-zone-aware calendar helpers (design §4.1, C18).
 *
 * Pure: callers pass instants and IANA time zones explicitly. Uses only the
 * built-in `Intl` API, so no zone database is bundled.
 */
import type { DayKey, ISO } from '../types';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Wall-clock components of an instant in a time zone. */
export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const p = parts.find((x) => x.type === type);
    return p ? Number(p.value) : 0;
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

/** UTC offset of `timeZone` at instant `ms`, in minutes (e.g. -240 for EDT). */
export function offsetMinutes(ms: number, timeZone: string): number {
  const p = zonedParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(ms / 1000) * 1000;
  return Math.round((asUtc - truncated) / MINUTE_MS);
}

export function toMs(instant: ISO | number): number {
  return typeof instant === 'number' ? instant : Date.parse(instant);
}

export function toISO(ms: number): ISO {
  return new Date(ms).toISOString();
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

export function formatDayKey(year: number, month: number, day: number): DayKey {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function parseDayKey(day: DayKey): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new RangeError(`Invalid DayKey: ${day}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Local calendar day of an instant. */
export function toDayKey(instant: ISO | number, timeZone: string): DayKey {
  const p = zonedParts(toMs(instant), timeZone);
  return formatDayKey(p.year, p.month, p.day);
}

/** Calendar arithmetic on day keys (time-zone independent). */
export function addDays(day: DayKey, n: number): DayKey {
  const { year, month, day: d } = parseDayKey(day);
  const t = new Date(Date.UTC(year, month - 1, d + n));
  return formatDayKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole calendar days from `a` to `b` (positive when `b` is later). */
export function diffDays(a: DayKey, b: DayKey): number {
  const pa = parseDayKey(a);
  const pb = parseDayKey(b);
  return Math.round((Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / DAY_MS);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(day: DayKey): number {
  const { year, month, day: d } = parseDayKey(day);
  return new Date(Date.UTC(year, month - 1, d)).getUTCDay();
}

/** The seven day keys of the week containing `day`. `weekStartsOn` 1 = Monday. */
export function weekDays(day: DayKey, weekStartsOn: 0 | 1 = 1): DayKey[] {
  const offset = (weekdayOf(day) - weekStartsOn + 7) % 7;
  const first = addDays(day, -offset);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

export function dayRange(first: DayKey, count: number): DayKey[] {
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/**
 * Instant for a local wall-clock time. `minuteOfDay` may exceed 1440 to roll
 * into following days. Times inside a spring-forward gap resolve forward,
 * matching how wall clocks skip the missing hour.
 */
export function zonedTimeToMs(day: DayKey, minuteOfDay: number, timeZone: string): number {
  const { year, month, day: d } = parseDayKey(day);
  const wall = Date.UTC(year, month - 1, d) + minuteOfDay * MINUTE_MS;
  const firstGuess = wall - offsetMinutes(wall, timeZone) * MINUTE_MS;
  const offset2 = offsetMinutes(firstGuess, timeZone);
  const second = wall - offset2 * MINUTE_MS;
  if (offsetMinutes(second, timeZone) === offset2) return second;
  // Spring-forward gap: no wall time matches; use the later offset.
  return Math.max(firstGuess, second);
}

export function startOfDayMs(day: DayKey, timeZone: string): number {
  return zonedTimeToMs(day, 0, timeZone);
}

/** Exclusive end of the local day (start of the next day). */
export function endOfDayMs(day: DayKey, timeZone: string): number {
  return startOfDayMs(addDays(day, 1), timeZone);
}

/** Length of a local day in minutes (1380 / 1440 / 1500 around DST). */
export function dayLengthMin(day: DayKey, timeZone: string): number {
  return Math.round((endOfDayMs(day, timeZone) - startOfDayMs(day, timeZone)) / MINUTE_MS);
}

export interface DaySlice {
  day: DayKey;
  startMs: number;
  endMs: number;
}

/** Split `[startMs, endMs)` at local midnights. */
export function splitByLocalDay(startMs: number, endMs: number, timeZone: string): DaySlice[] {
  const out: DaySlice[] = [];
  if (!(endMs > startMs)) return out;
  let cursor = startMs;
  let day = toDayKey(cursor, timeZone);
  while (cursor < endMs) {
    const dayEnd = endOfDayMs(day, timeZone);
    const sliceEnd = Math.min(dayEnd, endMs);
    out.push({ day, startMs: cursor, endMs: sliceEnd });
    cursor = sliceEnd;
    day = addDays(day, 1);
  }
  return out;
}

/** Local wall-clock minute of the day (0-1439) for an instant. */
export function minuteOfDay(ms: number, timeZone: string): number {
  const p = zonedParts(ms, timeZone);
  return p.hour * 60 + p.minute;
}

export function minutesBetween(startMs: number, endMs: number): number {
  return (endMs - startMs) / MINUTE_MS;
}

/** Validate an IANA zone name. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Thu 29 Oct`. */
export function formatDayLabel(day: DayKey): string {
  const { month, day: d } = parseDayKey(day);
  return `${WEEKDAY_SHORT[weekdayOf(day)]} ${d} ${MONTH_SHORT[month - 1]}`;
}

/** `HH:MM` wall time in a zone. */
export function formatWallTime(instant: ISO | number, timeZone: string): string {
  const p = zonedParts(toMs(instant), timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** `Thu 29 Oct 21:00`. */
export const formatInstantLabel = (instant: ISO | number, timeZone: string): string =>
  `${formatDayLabel(toDayKey(instant, timeZone))} ${formatWallTime(instant, timeZone)}`;

/** `2 h 15 min`, `45 min`. */
export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
