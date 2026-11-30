/**
 * Workspace selection (design §4, C5). The active workspace ID is one of the
 * three values Razai keeps in `localStorage`.
 */
import { RazaiDB, WORKSPACE_IDS, type WorkspaceId } from './db';

export const WORKSPACE_STORAGE_KEY = 'razai.workspaceId';

const instances = new Map<WorkspaceId, RazaiDB>();

export function getDb(id: WorkspaceId): RazaiDB {
  let db = instances.get(id);
  if (!db) {
    db = new RazaiDB(id);
    instances.set(id, db);
  }
  return db;
}

/** Close and forget a cached instance (used before deleting a database). */
export function releaseDb(id: WorkspaceId): void {
  instances.get(id)?.close();
  instances.delete(id);
}

export function readActiveWorkspace(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): WorkspaceId {
  const v = storage?.getItem(WORKSPACE_STORAGE_KEY);
  return (WORKSPACE_IDS as readonly string[]).includes(v ?? '') ? (v as WorkspaceId) : 'user';
}

export function writeActiveWorkspace(id: WorkspaceId, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  storage?.setItem(WORKSPACE_STORAGE_KEY, id);
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined; // Access can throw in some privacy modes.
  }
}
