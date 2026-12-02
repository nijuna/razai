/**
 * Offline and resilience (Task 29): another tab's writes and resets refresh
 * this tab, and storage problems show banners.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { App } from '@app/App';
import { StorageBanners } from '@app/StorageBanners';
import { RangeSet } from 'dexie';
import { DEXIE_MUTATION_CHANNEL, createTabSync, defaultChannelFactory, setTabSyncForTest } from '@data/tabSync';
import { emitStorageEvent } from '@data/storageEvents';
import { byText, click, render, seedDemo, waitFor, type Harness } from '../uiHarness';

let h: Harness | null = null;
beforeEach(() => setTabSyncForTest(createTabSync(defaultChannelFactory, 'this-tab')));
afterEach(() => {
  h?.unmount();
  h = null;
  setTabSyncForTest(null);
});

/** Write a record the way another tab's IndexedDB connection would, without this tab's Dexie seeing it. */
function rawPut(dbName: string, store: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName);
    req.onsuccess = () => {
      const tx = req.result.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => (req.result.close(), resolve());
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

describe('multi-tab sync', () => {
  it('refreshes this tab when another tab announces a write', async () => {
    await seedDemo('curriculum', undefined, 'UTC');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS201/));
    const T = '2026-01-01T00:00:00.000Z';
    await rawPut('razai-demo', 'courses', { id: 'c-phil', code: 'PHIL101', title: 'Ethics', color: '#8A8478', credits: 3, gradeScale: [], createdAt: T, updatedAt: T });
    // Not visible yet: this tab's queries have not been told about the write.
    await new Promise((r) => setTimeout(r, 100));
    expect(byText(c, 'ul[aria-label="Courses"] button', /PHIL101/)).toBeUndefined();
    const otherTab = createTabSync(defaultChannelFactory, 'other-tab');
    otherTab.announceMutation('demo', 'courses');
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /PHIL101/));
    otherTab.close();
  });

  it("refreshes through Dexie's own cross-tab message, as another tab's Dexie sends it", async () => {
    await seedDemo('curriculum', undefined, 'UTC');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS201/));
    const T = '2026-01-01T00:00:00.000Z';
    await rawPut('razai-demo', 'courses', { id: 'c-hist', code: 'HIST100', title: 'History', color: '#8A8478', credits: 3, gradeScale: [], createdAt: T, updatedAt: T });
    const dexieOfOtherTab = new BroadcastChannel(DEXIE_MUTATION_CHANNEL);
    dexieOfOtherTab.postMessage({ 'idb://razai-demo/courses/': new RangeSet(-Infinity, [[]]) });
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /HIST100/));
    dexieOfOtherTab.close();
  });

  it('reopens the workspace and explains why when another tab resets it', async () => {
    await seedDemo('curriculum', undefined, 'UTC');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS201/));
    const otherTab = createTabSync(defaultChannelFactory, 'other-tab');
    otherTab.announceReset('demo', 'demo-reset');
    await waitFor(() => /reset or restored in another Razai tab/.test(c.textContent ?? ''));
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS201/));
    otherTab.close();
  });

  it('ignores messages about the other workspace', async () => {
    await seedDemo('curriculum', undefined, 'UTC');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS201/));
    const otherTab = createTabSync(defaultChannelFactory, 'other-tab');
    otherTab.announceReset('user', 'backup-restore');
    await new Promise((r) => setTimeout(r, 100));
    expect(c.textContent).not.toContain('reset or restored in another Razai tab');
    otherTab.close();
  });
});

describe('storage banners', () => {
  it('shows blocked, versionchange, quota, and persistence messages, each dismissible', async () => {
    h = await render(<StorageBanners />);
    const c = h.container;
    await act(async () => {
      emitStorageEvent({ type: 'blocked', workspaceId: 'user' });
      emitStorageEvent({ type: 'versionchange', workspaceId: 'user' });
      emitStorageEvent({ type: 'quota', workspaceId: 'user' });
      emitStorageEvent({ type: 'quota', workspaceId: 'user' }); // duplicates collapse
      emitStorageEvent({ type: 'persist-denied' });
    });
    expect(c.querySelectorAll('[role="alert"]').length).toBe(3);
    expect(c.querySelectorAll('[role="status"]').length).toBe(1);
    expect(c.textContent).toContain('Close other Razai tabs to finish updating local storage.');
    expect(c.textContent).toContain('Razai was updated in another tab. Reload this tab to continue.');
    expect(c.textContent).toContain('Browser storage is full. Export a backup from Settings');
    await click(byText(c, 'button', 'Dismiss'));
    expect(c.querySelectorAll('[role="alert"], [role="status"]').length).toBe(3);
  });
});
