/** Week-grid geometry: block positions, overlap lanes, and drag snapping. */
import type { Block, DayKey } from '@core/types';
import { minuteOfDay, splitByLocalDay, toMs, zonedTimeToMs } from '@core/time';

export const GRID_START_MIN = 6 * 60;
export const GRID_END_MIN = 24 * 60;
export const SNAP_MIN = 30;
export const PX_PER_MIN = 0.8;
export const GRID_HEIGHT_PX = (GRID_END_MIN - GRID_START_MIN) * PX_PER_MIN;

export interface PlacedBlock {
  block: Block;
  /** Wall-clock minutes within the day for this slice. */
  startMin: number;
  endMin: number;
  lane: number;
  lanes: number;
  /** True when this slice continues from the previous day or into the next. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** Slices of `blocks` that fall on `day`, with side-by-side lanes for overlaps. */
export function layoutDay(blocks: readonly Block[], day: DayKey, timeZone: string): PlacedBlock[] {
  const items: Omit<PlacedBlock, 'lane' | 'lanes'>[] = [];
  for (const b of blocks) {
    const slice = splitByLocalDay(toMs(b.start), toMs(b.end), timeZone).find((s) => s.day === day);
    if (!slice) continue;
    const startMin = minuteOfDay(slice.startMs, timeZone);
    const lenMin = Math.round((slice.endMs - slice.startMs) / 60_000);
    items.push({
      block: b,
      startMin,
      endMin: Math.min(24 * 60, startMin + lenMin),
      continuesBefore: slice.startMs > toMs(b.start),
      continuesAfter: slice.endMs < toMs(b.end),
    });
  }
  items.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || (a.block.id < b.block.id ? -1 : 1));

  // Greedy lane assignment within clusters of transitively overlapping items.
  const out: PlacedBlock[] = [];
  let cluster: PlacedBlock[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) out.push({ ...c, lanes });
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length && it.startMin >= clusterEnd) flush();
    const laneEnds: number[] = [];
    for (const c of cluster) laneEnds[c.lane] = Math.max(laneEnds[c.lane] ?? -1, c.endMin);
    let lane = laneEnds.findIndex((end) => end <= it.startMin);
    if (lane === -1) lane = laneEnds.length;
    cluster.push({ ...it, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, it.endMin);
  }
  if (cluster.length) flush();
  return out;
}

export const snap = (min: number, step = SNAP_MIN): number => Math.round(min / step) * step;

/**
 * New start/end for a block dragged to `targetDay` by `deltaYpx`. Keeps the
 * duration, snaps the start to 30 minutes, and keeps the start inside the day.
 */
export function droppedTimes(
  block: Pick<Block, 'start' | 'end'>,
  targetDay: DayKey,
  deltaYpx: number,
  timeZone: string,
): { start: string; end: string } {
  const startMs = toMs(block.start);
  const durMs = toMs(block.end) - startMs;
  const origMin = minuteOfDay(startMs, timeZone);
  const newMin = Math.min(24 * 60 - SNAP_MIN, Math.max(0, snap(origMin + deltaYpx / PX_PER_MIN)));
  const newStart = zonedTimeToMs(targetDay, newMin, timeZone);
  return { start: new Date(newStart).toISOString(), end: new Date(newStart + durMs).toISOString() };
}

/** Minute of day for a click at `offsetYpx` within a day column, snapped down to 30 minutes. */
export function minuteAtOffset(offsetYpx: number): number {
  const raw = GRID_START_MIN + offsetYpx / PX_PER_MIN;
  return Math.min(GRID_END_MIN - SNAP_MIN, Math.max(GRID_START_MIN, Math.floor(raw / SNAP_MIN) * SNAP_MIN));
}
