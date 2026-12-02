/**
 * Storage health events surfaced to the UI as banners (design §13, C6).
 */
import type { WorkspaceId } from './db';

export type StorageEvent =
  | { type: 'blocked'; workspaceId: WorkspaceId }
  | { type: 'versionchange'; workspaceId: WorkspaceId }
  | { type: 'quota'; workspaceId: WorkspaceId }
  /** Another tab reset or restored this workspace; this tab reopened it. */
  | { type: 'remote-reset'; workspaceId: WorkspaceId; reason: 'demo-reset' | 'backup-restore' }
  | { type: 'persist-denied' };

type Listener = (e: StorageEvent) => void;
const listeners = new Set<Listener>();

export function onStorageEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitStorageEvent(e: StorageEvent): void {
  for (const l of listeners) l(e);
}

let persistRequested = false;

/** Ask the browser not to evict site data. Called once, on the first write. */
export async function ensurePersistentStorage(): Promise<void> {
  if (persistRequested) return;
  persistRequested = true;
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storage?.persist) return;
  try {
    if (await storage.persisted()) return;
    const granted = await storage.persist();
    if (!granted) emitStorageEvent({ type: 'persist-denied' });
  } catch {
    // Not fatal: the browser keeps best-effort storage.
  }
}

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name ?? '';
  const inner = (err as { inner?: { name?: string } }).inner?.name ?? '';
  return name === 'QuotaExceededError' || inner === 'QuotaExceededError';
}
