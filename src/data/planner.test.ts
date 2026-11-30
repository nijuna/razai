import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { capacityForDays, rebalance } from '@core/planner';
import { toDayKey } from '@core/time';
import { loadDemoStudent } from './seed/loadDemo';
import { getDb, releaseDb } from './workspace';
import { applyRebalance, deleteTaskWithBlocks, undoRebalance } from './planner';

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

    const undo = await applyRebalance(db, before, result);
    const after = await db.blocks.toArray();
    const byId = (xs: typeof before) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(after)).toEqual(byId(result.blocks));
    expect(undo.summary.moved + undo.summary.added + undo.summary.removed).toBe(result.diff.length);

    await undoRebalance(db, undo);
    expect(byId(await db.blocks.toArray())).toEqual(byId(before));
  });

  it('deletes a task with its unpinned blocks', async () => {
    const db = getDb('demo');
    expect(await db.blocks.where('taskId').equals('k-cs201-lab4').count()).toBe(1);
    await deleteTaskWithBlocks(db, 'k-cs201-lab4');
    expect(await db.tasks.get('k-cs201-lab4')).toBeUndefined();
    expect(await db.blocks.where('taskId').equals('k-cs201-lab4').count()).toBe(0);
  });
});
