/** Planner write operations: apply and undo a rebalance proposal, delete tasks. */
import type { Block, ID } from '@core/types';
import type { RebalanceResult } from '@core/planner';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

export interface RebalanceUndo {
  /** Original versions of blocks that were moved or removed. */
  restore: Block[];
  /** IDs of blocks the rebalance created. */
  removeIds: ID[];
  summary: { moved: number; added: number; removed: number };
}

/** Persist a rebalance proposal in one transaction and return what is needed to undo it. */
export async function applyRebalance(db: RazaiDB, before: readonly Block[], result: RebalanceResult): Promise<RebalanceUndo> {
  const beforeById = new Map(before.map((b) => [b.id, b]));
  const afterById = new Map(result.blocks.map((b) => [b.id, b]));
  const toPut: Block[] = [];
  const toDelete: ID[] = [];
  const restore: Block[] = [];
  const removeIds: ID[] = [];
  const summary = { moved: 0, added: 0, removed: 0 };
  for (const d of result.diff) {
    if (d.kind === 'removed') {
      toDelete.push(d.blockId);
      const orig = beforeById.get(d.blockId);
      if (orig) restore.push(orig);
      summary.removed++;
    } else {
      const next = afterById.get(d.blockId);
      if (!next) continue;
      toPut.push(next);
      if (d.kind === 'moved') {
        const orig = beforeById.get(d.blockId);
        if (orig) restore.push(orig);
        summary.moved++;
      } else {
        removeIds.push(d.blockId);
        summary.added++;
      }
    }
  }
  await write(db, () =>
    db.transaction('rw', db.blocks, async () => {
      await db.blocks.bulkDelete(toDelete);
      await db.blocks.bulkPut(toPut);
    }),
  );
  return { restore, removeIds, summary };
}

export async function undoRebalance(db: RazaiDB, undo: RebalanceUndo): Promise<void> {
  await write(db, () =>
    db.transaction('rw', db.blocks, async () => {
      await db.blocks.bulkDelete(undo.removeIds);
      await db.blocks.bulkPut(undo.restore);
    }),
  );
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
