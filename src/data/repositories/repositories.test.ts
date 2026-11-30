import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { createRepositories } from './index';
import { getDb, readActiveWorkspace, releaseDb, writeActiveWorkspace, WORKSPACE_STORAGE_KEY } from '../workspace';

describe('repositories', () => {
  beforeEach(async () => {
    releaseDb('user');
    await Dexie.delete('razai-user');
  });

  it('stamps createdAt on insert and updatedAt on every write', async () => {
    let now = '2026-10-26T08:00:00.000Z';
    const repos = createRepositories(getDb('user'), () => now);
    const t = await repos.tasks.put({ id: 't1', title: 'Read', durationMin: 30, weight: 1, splittable: true, status: 'todo', source: 'manual' });
    expect(t.createdAt).toBe(now);
    now = '2026-10-26T09:00:00.000Z';
    expect(await repos.tasks.update('t1', { status: 'done' })).toBe(true);
    const after = await repos.tasks.get('t1');
    expect(after?.status).toBe('done');
    expect(after?.createdAt).toBe('2026-10-26T08:00:00.000Z');
    expect(after?.updatedAt).toBe(now);
    expect(await repos.tasks.update('missing', { status: 'done' })).toBe(false);
  });

  it('returns default settings until settings are saved', async () => {
    const repos = createRepositories(getDb('user'));
    const s = await repos.settings.get();
    expect(s.capacityMinByWeekday).toHaveLength(7);
    await repos.settings.save({ ...s, interleave: true });
    expect((await repos.settings.get()).interleave).toBe(true);
  });

  it('keeps secrets in their own store', async () => {
    const db = getDb('user');
    const repos = createRepositories(db);
    await repos.secrets.set({ provider: 'openai', key: 'sk-test' });
    expect((await repos.secrets.get('openai'))?.key).toBe('sk-test');
    await repos.secrets.remove('openai');
    expect(await repos.secrets.get('openai')).toBeUndefined();
  });

  it('queries blocks by time range', async () => {
    const repos = createRepositories(getDb('user'), () => '2026-01-01T00:00:00.000Z');
    const base = { kind: 'study' as const, pinned: false, origin: 'user' as const };
    await repos.blocks.put({ id: 'a', start: '2026-10-26T09:00:00.000Z', end: '2026-10-26T10:00:00.000Z', ...base });
    await repos.blocks.put({ id: 'b', start: '2026-10-27T09:00:00.000Z', end: '2026-10-27T10:00:00.000Z', ...base });
    const r = await repos.blocksBetween('2026-10-26T00:00:00.000Z', '2026-10-27T00:00:00.000Z');
    expect(r.map((x) => x.id)).toEqual(['a']);
  });
});

describe('workspace selection', () => {
  it('defaults to the user workspace and persists the choice', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readActiveWorkspace(storage)).toBe('user');
    writeActiveWorkspace('demo', storage);
    expect(store.get(WORKSPACE_STORAGE_KEY)).toBe('demo');
    expect(readActiveWorkspace(storage)).toBe('demo');
    store.set(WORKSPACE_STORAGE_KEY, 'bogus');
    expect(readActiveWorkspace(storage)).toBe('user');
  });
});
