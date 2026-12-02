/**
 * Multi-tab coordination (C6, Task 29). Dexie already re-runs live queries
 * when another tab writes; this channel makes that explicit and also covers
 * what Dexie cannot convey: a database deleted and recreated by Reset Demo or
 * a backup restore. Every Razai tab joins `razai-tabs`; messages carry the
 * sender's tab ID so a tab ignores its own posts.
 */
import { RangeSet } from 'dexie';
import type { WorkspaceId } from './db';

export const TAB_CHANNEL = 'razai-tabs';

export type TabMessage =
  | { v: 1; from: string; kind: 'mutated'; workspaceId: WorkspaceId; tables: string[] }
  | { v: 1; from: string; kind: 'reset'; workspaceId: WorkspaceId; reason: 'demo-reset' | 'backup-restore' };

export interface ChannelLike {
  postMessage(m: unknown): void;
  close(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}

export type ChannelFactory = (name: string) => ChannelLike | null;

export const defaultChannelFactory: ChannelFactory = (name) => {
  if (typeof BroadcastChannel === 'undefined') return null;
  const bc = new BroadcastChannel(name) as unknown as ChannelLike & { unref?: () => void };
  bc.unref?.(); // Node only: do not keep a process alive for this channel.
  return bc;
};

const isMessage = (d: unknown): d is TabMessage =>
  !!d && typeof d === 'object' && (d as TabMessage).v === 1 && typeof (d as TabMessage).from === 'string' && ((d as TabMessage).kind === 'mutated' || (d as TabMessage).kind === 'reset');

export interface TabSync {
  tabId: string;
  announceMutation(workspaceId: WorkspaceId, table: string): void;
  announceReset(workspaceId: WorkspaceId, reason: 'demo-reset' | 'backup-restore'): void;
  subscribe(fn: (m: TabMessage) => void): () => void;
  close(): void;
}

/** Mutations are coalesced so a burst of writes sends one message. */
export const MUTATION_COALESCE_MS = 50;

export function createTabSync(factory: ChannelFactory = defaultChannelFactory, tabId: string = crypto.randomUUID()): TabSync {
  const channel = factory(TAB_CHANNEL);
  const listeners = new Set<(m: TabMessage) => void>();
  const pending = new Map<WorkspaceId, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (channel) {
    channel.onmessage = (e) => {
      if (!isMessage(e.data) || e.data.from === tabId) return;
      for (const l of listeners) l(e.data);
    };
  }
  const flush = () => {
    timer = null;
    for (const [workspaceId, tables] of pending) channel?.postMessage({ v: 1, from: tabId, kind: 'mutated', workspaceId, tables: [...tables].sort() } satisfies TabMessage);
    pending.clear();
  };
  return {
    tabId,
    announceMutation(workspaceId, table) {
      if (!channel) return;
      const set = pending.get(workspaceId) ?? new Set<string>();
      set.add(table);
      pending.set(workspaceId, set);
      timer ??= setTimeout(flush, MUTATION_COALESCE_MS);
    },
    announceReset(workspaceId, reason) {
      channel?.postMessage({ v: 1, from: tabId, kind: 'reset', workspaceId, reason } satisfies TabMessage);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    close() {
      if (timer) clearTimeout(timer);
      channel?.close();
      listeners.clear();
    },
  };
}

let shared: TabSync | null = null;

/** The tab-wide instance used by the database layer and the UI. */
export function tabSync(): TabSync {
  shared ??= createTabSync();
  return shared;
}

/** Tests: replace the shared instance. */
export function setTabSyncForTest(t: TabSync | null): void {
  shared?.close();
  shared = t;
}

/** Dexie's own cross-tab channel name (dexie 4.x, `STORAGE_MUTATED_DOM_EVENT_NAME`). */
export const DEXIE_MUTATION_CHANNEL = 'x-storagemutated-1';
let dexieChannel: ChannelLike | null | undefined;

/**
 * Make this tab's Dexie drop its cached live-query results and re-run them,
 * exactly as it does when another tab's Dexie reports a write. Used when the
 * Razai channel reports a mutation (for example if Dexie's own message was missed).
 */
export function invalidateLocalQueries(factory: ChannelFactory = defaultChannelFactory): void {
  dexieChannel ??= factory(DEXIE_MUTATION_CHANNEL);
  // The "everything changed" set Dexie itself uses after a page is restored from the back/forward cache.
  dexieChannel?.postMessage({ all: new RangeSet(-Infinity, [[]]) });
}

