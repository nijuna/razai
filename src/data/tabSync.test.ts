import { afterEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { createTabSync, defaultChannelFactory, setTabSyncForTest, type ChannelFactory, type ChannelLike, type TabMessage } from './tabSync';
import { getDb, releaseDb } from './workspace';
import { createRepositories } from './repositories';
import { onStorageEvent, isQuotaError, type StorageEvent } from './storageEvents';
import { RazaiDB } from './db';

/** In-memory "browser": channels with the same name deliver to each other, never to themselves. */
function fakeBus(): ChannelFactory {
  const channels = new Set<ChannelLike>();
  return () => {
    const ch: ChannelLike = {
      onmessage: null,
      postMessage: (m) => {
        for (const other of channels) if (other !== ch) queueMicrotask(() => other.onmessage?.({ data: structuredClone(m) }));
      },
      close: () => void channels.delete(ch),
    };
    channels.add(ch);
    return ch;
  };
}
const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));

afterEach(() => setTabSyncForTest(null));

describe('tab sync channel', () => {
  it('delivers coalesced mutations and resets to other tabs, never to the sender', async () => {
    const bus = fakeBus();
    const a = createTabSync(bus, 'tab-a');
    const b = createTabSync(bus, 'tab-b');
    const gotA: TabMessage[] = [];
    const gotB: TabMessage[] = [];
    a.subscribe((m) => gotA.push(m));
    b.subscribe((m) => gotB.push(m));
    a.announceMutation('demo', 'blocks');
    a.announceMutation('demo', 'activity');
    a.announceMutation('demo', 'blocks');
    a.announceReset('demo', 'demo-reset');
    await tick();
    expect(gotB).toEqual([
      { v: 1, from: 'tab-a', kind: 'reset', workspaceId: 'demo', reason: 'demo-reset' },
      { v: 1, from: 'tab-a', kind: 'mutated', workspaceId: 'demo', tables: ['activity', 'blocks'] },
    ]);
    expect(gotA).toEqual([]);
    a.close();
    b.close();
  });

  it('ignores malformed messages and works with the real BroadcastChannel', async () => {
    const a = createTabSync(defaultChannelFactory, 'real-a');
    const b = createTabSync(defaultChannelFactory, 'real-b');
    const got: TabMessage[] = [];
    b.subscribe((m) => got.push(m));
    const raw = new BroadcastChannel('razai-tabs');
    raw.postMessage({ hello: 'world' });
    raw.postMessage({ v: 2, from: 'x', kind: 'reset' });
    a.announceReset('user', 'backup-restore');
    await tick();
    expect(got).toEqual([{ v: 1, from: 'real-a', kind: 'reset', workspaceId: 'user', reason: 'backup-restore' }]);
    raw.close();
    a.close();
    b.close();
  });

  it('is a no-op without BroadcastChannel support', () => {
    const t = createTabSync(() => null, 'solo');
    expect(() => (t.announceMutation('user', 'x'), t.announceReset('user', 'demo-reset'), t.close())).not.toThrow();
  });
});

describe('database writes announce themselves to other tabs', () => {
  it('every committed write on a workspace database is announced once per table', async () => {
    const bus = fakeBus();
    setTabSyncForTest(createTabSync(bus, 'this-tab'));
    const other = createTabSync(bus, 'other-tab');
    const got: TabMessage[] = [];
    other.subscribe((m) => got.push(m));
    releaseDb('user');
    await Dexie.delete('razai-user');
    const repos = createRepositories(getDb('user'), () => '2026-01-01T00:00:00.000Z');
    await repos.courses.put({ id: 'c', code: 'X1', title: 'X', color: '#fff', credits: 1, gradeScale: [] });
    await repos.tasks.put({ id: 't', title: 'T', durationMin: 30, weight: 1, splittable: true, status: 'todo', source: 'manual' });
    await tick();
    expect(got).toEqual([{ v: 1, from: 'this-tab', kind: 'mutated', workspaceId: 'user', tables: ['courses', 'tasks'] }]);
    other.close();
  });
});

describe('storage health events', () => {
  const capture = () => {
    const events: StorageEvent[] = [];
    const off = onStorageEvent((e) => events.push(e));
    return { events, off };
  };

  it('reports QuotaExceededError from a write, directly or wrapped by Dexie', async () => {
    releaseDb('user');
    await Dexie.delete('razai-user');
    const db = getDb('user');
    const repos = createRepositories(db);
    const { events, off } = capture();
    const spy = vi.spyOn(db.courses, 'put').mockRejectedValueOnce(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
    await expect(repos.courses.put({ id: 'c', code: 'X', title: 'X', color: '#fff', credits: 1, gradeScale: [] })).rejects.toThrow('full');
    spy.mockRestore();
    expect(events).toContainEqual({ type: 'quota', workspaceId: 'user' });
    expect(isQuotaError({ name: 'AbortError', inner: { name: 'QuotaExceededError' } })).toBe(true);
    expect(isQuotaError(new Error('other'))).toBe(false);
    off();
  });

  it('closes and reports versionchange when another tab upgrades the schema', async () => {
    releaseDb('user');
    await Dexie.delete('razai-user');
    const db = getDb('user');
    await db.open();
    const { events, off } = capture();
    // Another tab opens the same database with a newer schema.
    const newer = new Dexie('razai-user');
    newer.version(9).stores({ courses: 'id', extra: 'id' });
    await newer.open();
    expect(events).toContainEqual({ type: 'versionchange', workspaceId: 'user' });
    expect(db.isOpen()).toBe(false);
    newer.close();
    off();
  });

  it('reports a blocked upgrade while an older tab keeps the database open', async () => {
    releaseDb('user');
    await Dexie.delete('razai-user');
    // An "older tab" holds version 1 open and ignores versionchange.
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('razai-user', 10);
      req.onupgradeneeded = () => req.result.createObjectStore('courses', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const { events, off } = capture();
    const db = new RazaiDB('user');
    const opening = db.open();
    await tick(150);
    expect(events).toContainEqual({ type: 'blocked', workspaceId: 'user' });
    old.close(); // the older tab closes; the upgrade can finish
    await opening;
    expect(db.isOpen()).toBe(true);
    db.close();
    off();
  });
});
