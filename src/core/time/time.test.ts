import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  addDays,
  dayLengthMin,
  diffDays,
  endOfDayMs,
  minuteOfDay,
  offsetMinutes,
  splitByLocalDay,
  startOfDayMs,
  toDayKey,
  weekDays,
  weekdayOf,
  zonedTimeToMs,
  HOUR_MS,
} from './index';

const NY = 'America/New_York';

describe('core/time', () => {
  it('computes offsets on both sides of the November DST transition', () => {
    expect(offsetMinutes(Date.parse('2026-10-31T12:00:00Z'), NY)).toBe(-240);
    expect(offsetMinutes(Date.parse('2026-11-02T12:00:00Z'), NY)).toBe(-300);
  });

  it('maps instants to local day keys', () => {
    // 03:30 UTC on Nov 1 is still Oct 31 in New York.
    expect(toDayKey('2026-11-01T03:30:00Z', NY)).toBe('2026-10-31');
    expect(toDayKey('2026-11-01T03:30:00Z', 'UTC')).toBe('2026-11-01');
    expect(toDayKey('2026-11-01T03:30:00Z', 'Asia/Karachi')).toBe('2026-11-01');
  });

  it('P-08 helper: the fall-back day is 25 hours long and the spring-forward day 23', () => {
    expect(dayLengthMin('2026-11-01', NY)).toBe(25 * 60);
    expect(dayLengthMin('2026-03-08', NY)).toBe(23 * 60);
    expect(dayLengthMin('2026-11-02', NY)).toBe(24 * 60);
  });

  it('resolves local midnight around DST', () => {
    expect(new Date(startOfDayMs('2026-11-01', NY)).toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(new Date(endOfDayMs('2026-11-01', NY)).toISOString()).toBe('2026-11-02T05:00:00.000Z');
  });

  it('resolves a wall time inside the spring-forward gap forward', () => {
    const ms = zonedTimeToMs('2026-03-08', 2 * 60 + 30, NY);
    expect(new Date(ms).toISOString()).toBe('2026-03-08T07:30:00.000Z'); // 03:30 EDT
  });

  it('splits an interval at local midnights, including a DST day', () => {
    const start = zonedTimeToMs('2026-10-31', 22 * 60, NY);
    const end = zonedTimeToMs('2026-11-02', 2 * 60, NY);
    const slices = splitByLocalDay(start, end, NY);
    expect(slices.map((s) => s.day)).toEqual(['2026-10-31', '2026-11-01', '2026-11-02']);
    expect((slices[1]!.endMs - slices[1]!.startMs) / HOUR_MS).toBe(25);
    expect(splitByLocalDay(end, start, NY)).toEqual([]);
  });

  it('does calendar arithmetic on day keys', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(diffDays('2026-10-26', '2026-10-29')).toBe(3);
    expect(weekdayOf('2026-10-29')).toBe(4); // Thursday
    expect(weekDays('2026-10-29')).toEqual([
      '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01',
    ]);
  });

  it('round-trips wall-clock minutes for arbitrary days and zones', () => {
    const zones = ['UTC', NY, 'Europe/London', 'Asia/Karachi', 'Australia/Lord_Howe', 'Asia/Kolkata'];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3650 }),
        fc.integer({ min: 0, max: 1439 }),
        fc.constantFrom(...zones),
        (offset, minute, tz) => {
          const day = addDays('2024-01-01', offset);
          const ms = zonedTimeToMs(day, minute, tz);
          expect(toDayKey(ms, tz)).toBe(day);
          // On DST transition days a wall time may be skipped; elsewhere it round-trips exactly.
          if (dayLengthMin(day, tz) === 1440) expect(minuteOfDay(ms, tz)).toBe(minute);
        },
      ),
    );
  });
});
