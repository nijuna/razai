import type { EntityTable } from 'dexie';
import type { ISO } from '@core/types';
import { emitStorageEvent, ensurePersistentStorage, isQuotaError } from '../storageEvents';
import type { RazaiDB } from '../db';

type Stamped = { id: string; createdAt: ISO; updatedAt: ISO };

export interface Repository<T extends Stamped> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  /** Insert or replace. Sets `updatedAt` (and `createdAt` when missing). */
  put(entity: Omit<T, 'createdAt' | 'updatedAt'> & Partial<Pick<T, 'createdAt' | 'updatedAt'>>): Promise<T>;
  bulkPut(entities: T[]): Promise<void>;
  update(id: string, changes: Partial<Omit<T, 'id' | 'createdAt'>>): Promise<boolean>;
  delete(id: string): Promise<void>;
}

/** Wrap a write: request persistent storage once and surface quota errors. */
export async function write<R>(db: RazaiDB, fn: () => Promise<R>): Promise<R> {
  void ensurePersistentStorage();
  try {
    return await fn();
  } catch (err) {
    if (isQuotaError(err)) emitStorageEvent({ type: 'quota', workspaceId: db.workspaceId });
    throw err;
  }
}

export function createRepository<T extends Stamped>(
  db: RazaiDB,
  table: EntityTable<T, 'id'>,
  clock: () => ISO,
): Repository<T> {
  return {
    list: () => table.toArray(),
    get: (id) => table.get(id as never),
    async put(entity) {
      const now = clock();
      const full = { ...entity, createdAt: entity.createdAt ?? now, updatedAt: now } as T;
      await write(db, () => table.put(full as never));
      return full;
    },
    bulkPut: (entities) => write(db, async () => void (await table.bulkPut(entities as never))),
    update: (id, changes) =>
      write(db, async () => (await table.update(id as never, { ...changes, updatedAt: clock() } as never)) > 0),
    delete: (id) => write(db, () => table.delete(id as never)),
  };
}
