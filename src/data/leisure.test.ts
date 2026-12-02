import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { toDayKey } from '@core/time';
import { getDb, releaseDb } from './workspace';
import { loadDemoStudent } from './seed/loadDemo';
import { itemFromCandidate, logWorkout, pinLiveMatch, scheduleRecovery, unpinLiveMatch } from './leisure';
import { undoEntry } from './events';

const NOW = '2026-10-26T03:00:00.000Z';
const TZ = 'Asia/Karachi';

describe('leisure data operations', () => {
  beforeEach(async () => {
    releaseDb('demo');
    await Dexie.delete('razai-demo');
    await loadDemoStudent(NOW, TZ);
  });

  it('scheduling a heavy film on the overloaded Thursday is deferred by the rules', async () => {
    const db = getDb('demo');
    const item = itemFromCandidate({ provider: 'tmdb', externalId: 'movie:1', kind: 'film', title: 'Dune: Part Two', year: 2024 }, NOW);
    expect(item.intensity).toBe('heavy');
    await db.recovery.put(item);
    const { entry, cascade } = await scheduleRecovery(db, item, '2026-10-29T15:00:00.000Z', 150, TZ, NOW); // Thu 20:00 PKT
    expect(entry.rule).toBe('leisure.schedule');
    expect(cascade.map((c) => c.rule)).toEqual(['leisure.deferOnOverload']);
    const block = (await db.blocks.filter((b) => b.recoveryItemId === item.id).first())!;
    expect(toDayKey(block.start, TZ)).not.toBe('2026-10-29');
  });

  it('pins and unpins a live match with capacity adjustments', async () => {
    const db = getDb('demo');
    const entries = await pinLiveMatch(db, 'r-match-2', NOW);
    expect(entries[0]!.rule).toBe('leisure.protectLiveMatch');
    expect(await db.capacity.count()).toBe(1);
    const item = (await db.recovery.get('r-match-2'))!;
    const { entry } = await unpinLiveMatch(db, item, NOW);
    expect(await db.capacity.count()).toBe(0);
    expect((await db.recovery.get('r-match-2'))!.pinned).toBe(false);
    await undoEntry(db, entry.id);
    expect(await db.capacity.count()).toBe(1);
  });

  it('logs a workout as a completed recovery item', async () => {
    const w = await logWorkout(getDb('demo'), { title: 'Run 5 km', durationMin: 30, intensity: 'light' }, NOW);
    expect(w).toMatchObject({ kind: 'workout', status: 'done', doneAt: NOW, durationMin: 30 });
  });
});
