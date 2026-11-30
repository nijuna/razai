import { describe, expect, it } from 'vitest';
import type { Block } from '@core/types';
import { droppedTimes, layoutDay, minuteAtOffset, PX_PER_MIN } from './layout';

const T = '2026-01-01T00:00:00.000Z';
const b = (id: string, start: string, end: string): Block => ({ id, kind: 'study', start, end, pinned: false, origin: 'user', createdAt: T, updatedAt: T });

describe('planner grid layout', () => {
  it('assigns side-by-side lanes to overlapping blocks only', () => {
    const placed = layoutDay(
      [
        b('a', '2026-10-29T09:00:00Z', '2026-10-29T11:00:00Z'),
        b('b', '2026-10-29T10:00:00Z', '2026-10-29T12:00:00Z'),
        b('c', '2026-10-29T13:00:00Z', '2026-10-29T14:00:00Z'),
      ],
      '2026-10-29',
      'UTC',
    );
    const byId = Object.fromEntries(placed.map((p) => [p.block.id, p]));
    expect([byId.a!.lane, byId.a!.lanes]).toEqual([0, 2]);
    expect([byId.b!.lane, byId.b!.lanes]).toEqual([1, 2]);
    expect([byId.c!.lane, byId.c!.lanes]).toEqual([0, 1]);
    expect(byId.a!.startMin).toBe(540);
  });

  it('clips a block that crosses midnight into two slices', () => {
    const late = b('x', '2026-10-29T22:00:00Z', '2026-10-30T01:00:00Z');
    const thu = layoutDay([late], '2026-10-29', 'UTC')[0]!;
    const fri = layoutDay([late], '2026-10-30', 'UTC')[0]!;
    expect([thu.startMin, thu.endMin, thu.continuesAfter]).toEqual([1320, 1440, true]);
    expect([fri.startMin, fri.endMin, fri.continuesBefore]).toEqual([0, 60, true]);
  });

  it('snaps drops to 30 minutes, keeps duration, and moves across days', () => {
    const block = b('a', '2026-10-29T09:00:00Z', '2026-10-29T10:30:00Z');
    // 40 minutes down snaps to 09:30; 50 minutes snaps to 10:00.
    expect(droppedTimes(block, '2026-10-30', 40 * PX_PER_MIN, 'UTC')).toEqual({
      start: '2026-10-30T09:30:00.000Z',
      end: '2026-10-30T11:00:00.000Z',
    });
    expect(droppedTimes(block, '2026-10-29', 50 * PX_PER_MIN, 'UTC').start).toBe('2026-10-29T10:00:00.000Z');
    expect(droppedTimes(block, '2026-10-29', -100_000, 'UTC').start).toBe('2026-10-29T00:00:00.000Z');
  });

  it('uses wall-clock time in the workspace zone', () => {
    const block = b('a', '2026-10-29T04:00:00Z', '2026-10-29T05:00:00Z'); // 09:00 PKT
    expect(droppedTimes(block, '2026-10-29', 60 * PX_PER_MIN, 'Asia/Karachi').start).toBe('2026-10-29T05:00:00.000Z');
  });

  it('maps a click offset to a snapped minute', () => {
    expect(minuteAtOffset(0)).toBe(360);
    expect(minuteAtOffset(45 * PX_PER_MIN)).toBe(390);
    expect(minuteAtOffset(1e6)).toBe(1410);
  });
});
