import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { capacityForDays, rebalance } from '@core/planner';
import { toDayKey } from '@core/time';
import { loadDemoStudent } from './seed/loadDemo';
import { getDb, releaseDb } from './workspace';
import { applyRebalance, deleteTaskWithBlocks } from './planner';
import { undoEntry } from './events';

const NOW = '2026-10-26T03:00:00.000Z';
const TZ = 'Asia/Karachi';

describe('planner data operations', () => {
  beforeEach(async () => {
    releaseDb('demo');
    await Dexie.delete('razai-demo');
    await loadDemoStudent(NOW, TZ);
  });

  it('applies a rebalance and undo restores the exact previous blocks', async () => {
    const db = getDb('demo');
    const before = await db.blocks.toArray();
    const settings = (await db.settings.get('settings'))!;
    const result = rebalance({
      now: NOW,
      timeZone: TZ,
      horizonDays: 14,
      tasks: await db.tasks.toArray(),
      blocks: before,
      assessments: await db.assessments.toArray(),
      capacityMinByDay: capacityForDays(toDayKey(NOW, TZ), 14, settings.capacityMinByWeekday),
      workingHours: settings.workingHours,
      interleave: false,
    });
    expect(result.diff.length).toBeGreaterThan(0);

    const { entry, summary } = await applyRebalance(db, result, { now: NOW });
    const after = await db.blocks.toArray();
    const ids = (xs: typeof before) => [...xs].sort((a, b) => a.id.localeCompare(b.id)).map((b) => `${b.id}@${b.start}-${b.end}`);
    expect(ids(after)).toEqual(ids(result.blocks));
    expect(summary.moved + summary.added + summary.removed).toBe(result.diff.length);
    const logged = (await db.activity.get(entry.id))!;
    expect(logged).toMatchObject({ rule: 'planner.rebalance', origin: 'user', module: 'planner', undone: false });

    expect(await undoEntry(db, entry.id)).toBe(true);
    expect(ids(await db.blocks.toArray())).toEqual(ids(before));
    expect((await db.activity.get(entry.id))!.undone).toBe(true);
    expect(await undoEntry(db, entry.id)).toBe(false);
  });

  it('deletes a task with its unpinned blocks', async () => {
    const db = getDb('demo');
    expect(await db.blocks.where('taskId').equals('k-cs201-lab4').count()).toBe(1);
    await deleteTaskWithBlocks(db, 'k-cs201-lab4');
    expect(await db.tasks.get('k-cs201-lab4')).toBeUndefined();
    expect(await db.blocks.where('taskId').equals('k-cs201-lab4').count()).toBe(0);
  });
});
