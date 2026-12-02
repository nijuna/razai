/** Leisure & Recovery write operations (task 23). Changes that affect the schedule go through the Activity Log. */
import type { ActivityEntry, Block, ISO, RecoveryItem } from '@core/types';
import type { RecoveryCandidate } from '@shared/api';
import { formatInstantLabel } from '@core/time';
import type { Effect } from '@core/rules';
import type { RazaiDB } from './db';
import { write } from './repositories/base';
import { dispatch, recordAction } from './events';

const HEAVY_KINDS: ReadonlySet<RecoveryItem['kind']> = new Set(['film', 'series', 'game']);

/** Default intensity: long-form screen time is heavy; reading, audio, and exercise are light. */
export const defaultIntensity = (kind: RecoveryItem['kind'], durationMin?: number): RecoveryItem['intensity'] =>
  HEAVY_KINDS.has(kind) || (durationMin ?? 0) > 90 ? 'heavy' : 'light';

export function itemFromCandidate(c: RecoveryCandidate, now: ISO): RecoveryItem {
  return {
    id: `rec-${c.provider}-${c.externalId}`.replace(/[^A-Za-z0-9:_-]/g, '_'),
    kind: c.kind,
    title: c.title,
    ...(c.subtitle ? { subtitle: c.subtitle } : {}),
    externalId: c.externalId,
    provider: c.provider,
    intensity: defaultIntensity(c.kind, c.durationMin),
    ...(c.durationMin ? { durationMin: c.durationMin } : {}),
    ...(c.liveAt ? { liveAt: c.liveAt } : {}),
    ...(c.url ? { url: c.url } : {}),
    pinned: false,
    status: 'planned',
    createdAt: now,
    updatedAt: now,
  };
}

/** Put a recovery block on the schedule; heavy blocks on loaded days may then be deferred by the rules. */
export async function scheduleRecovery(db: RazaiDB, item: RecoveryItem, start: ISO, durationMin: number, timeZone: string, now: ISO = new Date().toISOString()) {
  const block: Block = {
    id: crypto.randomUUID(),
    kind: 'leisure',
    title: item.title,
    start,
    end: new Date(Date.parse(start) + durationMin * 60_000).toISOString(),
    recoveryItemId: item.id,
    pinned: false,
    origin: 'user',
    createdAt: now,
    updatedAt: now,
  };
  return recordAction(db, { rule: 'leisure.schedule', module: 'leisure', origin: 'user', summary: `Scheduled “${item.title}” for ${formatInstantLabel(start, timeZone)}.`, effects: [{ kind: 'putBlocks', blocks: [block] }] }, { now });
}

/** Pin a live match: the `leisure.protectLiveMatch` rule protects its slot and reduces that day's capacity. */
export async function pinLiveMatch(db: RazaiDB, itemId: string, now: ISO = new Date().toISOString()): Promise<ActivityEntry[]> {
  await write(db, () => db.recovery.update(itemId, { pinned: true, updatedAt: now }));
  return dispatch(db, [{ type: 'RecoveryPinned', itemId }], { now });
}

/** Unpin: release the block, remove the capacity reduction (undoable). */
export async function unpinLiveMatch(db: RazaiDB, item: RecoveryItem, now: ISO = new Date().toISOString()) {
  const blocks = await db.blocks.filter((b) => b.recoveryItemId === item.id).toArray();
  const effects: Effect[] = [
    { kind: 'putRecovery', items: [{ ...item, pinned: false, updatedAt: now }] },
    ...(blocks.length ? [{ kind: 'putBlocks' as const, blocks: blocks.map((b) => ({ ...b, pinned: false })) }] : []),
    ...((await db.capacity.get(`cap-live-${item.id}`)) ? [{ kind: 'removeCapacity' as const, id: `cap-live-${item.id}` }] : []),
  ];
  return recordAction(db, { rule: 'leisure.unpinLiveMatch', module: 'leisure', origin: 'user', summary: `Unpinned “${item.title}”; its day's capacity is restored.`, effects }, { now });
}

export async function logWorkout(db: RazaiDB, input: { title: string; durationMin: number; intensity: RecoveryItem['intensity'] }, now: ISO = new Date().toISOString()): Promise<RecoveryItem> {
  const item: RecoveryItem = {
    id: crypto.randomUUID(),
    kind: 'workout',
    title: input.title.trim() || 'Workout',
    provider: 'manual',
    intensity: input.intensity,
    durationMin: input.durationMin,
    pinned: false,
    status: 'done',
    doneAt: now,
    createdAt: now,
    updatedAt: now,
  };
  await write(db, () => db.recovery.put(item));
  return item;
}

/**
 * Delete a recovery item together with its leisure blocks and its live-match
 * capacity adjustment, so no orphaned block or capacity reduction remains.
 * Recorded in the Activity Log with Undo; affected days are re-evaluated.
 */
export async function deleteRecoveryWithBlocks(db: RazaiDB, itemId: string, now: ISO = new Date().toISOString()) {
  const item = await db.recovery.get(itemId);
  if (!item) return null;
  const blocks = await db.blocks.filter((b) => b.recoveryItemId === itemId).toArray();
  const cap = await db.capacity.get(`cap-live-${itemId}`);
  const effects: Effect[] = [
    ...(blocks.length ? [{ kind: 'deleteBlocks' as const, ids: blocks.map((b) => b.id) }] : []),
    ...(cap ? [{ kind: 'removeCapacity' as const, id: cap.id }] : []),
    { kind: 'deleteRecovery', ids: [itemId] },
  ];
  const parts = [blocks.length && `${blocks.length} scheduled block${blocks.length === 1 ? '' : 's'}`, cap && 'its capacity reduction'].filter(Boolean);
  return recordAction(
    db,
    { rule: 'leisure.delete', module: 'leisure', origin: 'user', summary: `Deleted “${item.title}”${parts.length ? ` with ${parts.join(' and ')}` : ''}.`, effects },
    { now },
  );
}

