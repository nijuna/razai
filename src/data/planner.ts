/** Planner write operations: apply a rebalance proposal (undoable via the Activity Log) and delete tasks. */
import type { ActivityEntry, ID } from '@core/types';
import type { RebalanceResult } from '@core/planner';
import { effectsFromRebalance } from '@core/rules';
import type { RazaiDB } from './db';
import { write } from './repositories/base';
import { recordAction } from './events';

export interface RebalanceSummary {
  moved: number;
  added: number;
  removed: number;
}

export const summariseDiff = (result: RebalanceResult): RebalanceSummary => ({
  moved: result.diff.filter((d) => d.kind === 'moved').length,
  added: result.diff.filter((d) => d.kind === 'added').length,
  removed: result.diff.filter((d) => d.kind === 'removed').length,
});

/** Persist a rebalance proposal in one transaction, logged with Undo in the Activity Log. */
export async function applyRebalance(db: RazaiDB, result: RebalanceResult, opts: { now?: string } = {}): Promise<{ entry: ActivityEntry; summary: RebalanceSummary; cascade: ActivityEntry[] }> {
  const summary = summariseDiff(result);
  const unscheduled = result.unscheduled.length ? `; ${result.unscheduled.length} task(s) could not be scheduled` : '';
  const { entry, cascade } = await recordAction(
    db,
    {
      rule: 'planner.rebalance',
      module: 'planner',
      origin: 'user',
      cause: 'user',
      summary: `Rebalance applied: ${summary.moved} moved, ${summary.added} added, ${summary.removed} removed${unscheduled}.`,
      effects: effectsFromRebalance(result),
    },
    opts,
  );
  return { entry, summary, cascade };
}

/** Delete a task and its unpinned blocks. Pinned blocks are kept and unlinked. */
export async function deleteTaskWithBlocks(db: RazaiDB, taskId: ID): Promise<void> {
  await write(db, () =>
    db.transaction('rw', [db.tasks, db.blocks], async () => {
      const blocks = await db.blocks.where('taskId').equals(taskId).toArray();
      await db.blocks.bulkDelete(blocks.filter((b) => !b.pinned).map((b) => b.id));
      for (const b of blocks.filter((x) => x.pinned)) await db.blocks.update(b.id, { taskId: undefined });
      await db.tasks.delete(taskId);
    }),
  );
}
