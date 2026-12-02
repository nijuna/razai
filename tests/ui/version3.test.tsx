/**
 * Version 3 gate (task 26): the Demo Student's cross-module cascades work
 * offline with zero API keys (every fetch rejects, no secrets stored).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { App } from '@app/App';
import { getDb } from '@data/workspace';
import { idleFocusState, startFocus } from '@core/planner';
import { toDayKey } from '@core/time';
import { byText, click, flush, render, seedDemo, type, waitFor, type Harness } from '../uiHarness';

let h: Harness | null = null;
beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
});
afterEach(() => {
  h?.unmount();
  h = null;
  vi.unstubAllGlobals();
});

const tab = (c: HTMLElement, label: string | RegExp) => byText(c, '[role="tab"]', label);
const TZ = 'UTC';

describe('Version 3 cross-module cascades (offline, zero keys)', () => {
  it('Thursday overload defers the film to the weekend, and Undo in the Activity Log restores it', async () => {
    await seedDemo('activity', undefined, TZ);
    expect(await getDb('demo').secrets.count()).toBe(0);
    h = await render(<App />);
    const c = h.container;
    const entry = await waitFor(() => [...c.querySelectorAll('ol[aria-label="Activity Log"] li')].find((li) => /^Deferred “Film: Oppenheimer”/.test(li.querySelector('p')?.textContent ?? '')));
    expect(entry.textContent).toMatch(/because Thu \d+ \w+ is OVERLOAD/);
    expect(entry.textContent).toContain('Schedule changed → leisure.deferOnOverload');
    const film = (await getDb('demo').blocks.get('b-thu-film'))!;
    const weekday = new Date(film.start).getUTCDay();
    expect([0, 6]).toContain(weekday);

    await click(entry.querySelector('button[aria-label^="Undo"]'));
    await waitFor(async () => (await getDb('demo').activity.toArray()).some((e) => e.rule === 'leisure.deferOnOverload' && e.undone));
    expect(new Date((await getDb('demo').blocks.get('b-thu-film'))!.start).getUTCDay()).toBe(4);
    await waitFor(() => byText(c, 'span', 'Undone'));
  });

  it('pinning the live match front-loads Thursday study onto earlier days', async () => {
    await seedDemo('leisure', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => tab(c, 'Sports & Fitness')));
    const row = () => [...c.querySelectorAll('li')].find((li) => li.textContent?.startsWith('University Football Club'));
    await click(await waitFor(() => row() && byText(row()!, 'button', 'Unpin')));
    await waitFor(async () => (await getDb('demo').recovery.get('r-match'))?.pinned === false);
    const thursday = toDayKey((await getDb('demo').recovery.get('r-match'))!.liveAt!, TZ);
    const studyOnThursday = async () => (await getDb('demo').blocks.toArray()).filter((b) => b.taskId && toDayKey(b.start, TZ) === thursday).length;
    const before = await studyOnThursday();
    expect(before).toBeGreaterThan(0);

    await click(await waitFor(() => row() && byText(row()!, 'button', 'Pin live match')));
    await waitFor(() => /Protected the live match “University Football Club: league match”/.test(c.textContent ?? ''));
    expect(c.textContent).toMatch(/study rebalanced onto other days/);
    expect(await studyOnThursday()).toBeLessThan(before);
    expect(await getDb('demo').capacity.get('cap-live-r-match')).toMatchObject({ day: thursday, minutes: 135 });
    const log = await getDb('demo').activity.toArray();
    expect(log.some((e) => e.rule === 'leisure.protectLiveMatch' && !e.undone)).toBe(true);
  });

  it('completing a second focus session today unlocks a Recovery Break in the dock', async () => {
    await seedDemo('planner', undefined, TZ);
    const db = getDb('demo');
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    // One session already completed today, and a second still "running" since 26 minutes ago.
    await db.focusSessions.put({ id: 'today-1', plannedMin: 25, breakMin: 5, startedAt: iso(now - 70 * 60_000), endedAt: iso(now - 45 * 60_000), completed: true, createdAt: iso(now), updatedAt: iso(now) });
    await db.focusSessions.put({ id: 'today-2', plannedMin: 25, breakMin: 5, startedAt: iso(now - 26 * 60_000), completed: false, createdAt: iso(now), updatedAt: iso(now) });
    await db.meta.put({ key: 'focusTimer', value: JSON.stringify(startFocus(idleFocusState('25/5'), now - 26 * 60_000, 'today-2')) });
    if (toDayKey(now - 26 * 60_000, TZ) !== toDayKey(now, TZ)) return; // just after midnight: sessions span two days

    h = await render(<App />);
    const c = h.container;
    await waitFor(async () => (await db.breaks.count()) === 1);
    expect((await db.breaks.toArray())[0]).toMatchObject({ minutes: 15, sessionIds: ['today-1', 'today-2'] });
    expect((await db.activity.toArray()).some((e) => e.rule === 'focus.unlockBreak')).toBe(true);
    // The Planner shows the break, and the dock shows it after the Zeigarnik micro-step prompt.
    await waitFor(() => /Recovery Breaks today: 1 available of 1 unlocked/.test(c.textContent ?? ''));
    await waitFor(() => /What is the next micro-step\?/.test(c.textContent ?? ''));
    await click(byText(c, 'button', 'Skip'));
    await waitFor(() => /Recovery Break unlocked: 15 min/.test(c.textContent ?? ''));
    await click(byText(c, 'button', 'Take break'));
    await waitFor(async () => !!(await db.breaks.toArray())[0]?.usedAt);
  });

  it('a Blurting miss becomes a Concept Gap signal with an Activity Log entry', async () => {
    await seedDemo('notebook', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'ul[aria-label="Sources"] button', /^The Pigeonhole Principle/)));
    await click(tab(c, 'Blurting'));
    await click(await waitFor(() => byText(c, 'button', 'Hide source and start recall')));
    await type(c.querySelector('textarea[aria-label="Your recall"]'), 'If there are more items than containers, one container has two.');
    await click(byText(c, 'button', 'Compare with source'));
    await waitFor(() => /Concept Gap signals updated for .*Pigeonhole Principle/.test(c.textContent ?? ''));
    const entry = (await getDb('demo').activity.toArray()).find((e) => e.rule === 'recall.blurtToGaps')!;
    expect(entry.module).toBe('notebook');
    expect((await getDb('demo').gapSignals.where('sourceKey').equals(entry.key!).toArray()).map((g) => g.topicId)).toContain('t-cs220-pigeonhole');
  });

  it('exports the schedule as .ics from the Planner', async () => {
    await seedDemo('planner', undefined, TZ);
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: () => {} }));
    // jsdom cannot navigate to a download; the Blob passed to createObjectURL is what we check.
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    h = await render(<App />);
    await click(await waitFor(() => byText(h!.container, 'button', 'Export .ics')));
    await waitFor(() => created.length === 1);
    const text = await created[0]!.text();
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text).toContain('SUMMARY:CS220 Midterm Examination');
    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });
});

describe('Study Assistant with zero keys', () => {
  it('opens with Ctrl+J, answers from the demo cache, calibrates, and records overconfidence as a gap', async () => {
    await seedDemo('planner', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'button', 'Study Assistant'));
    const ev = new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    const drawer = await waitFor(() => c.querySelector<HTMLElement>('[role="dialog"][aria-label="Study Assistant"]'));
    await click(await waitFor(() => byText(drawer, 'button', 'Examine me on strong induction')));
    await waitFor(() => byText(drawer, 'span', 'Cached demo response'));
    expect(drawer.textContent).toContain('Why is that not enough');
    expect(drawer.textContent).not.toContain('If k+1 is composite'); // model answer hidden before rating
    await click(drawer.querySelector('button[aria-label="Confidence 5 of 5"]'));
    await waitFor(() => /If k\+1 is composite/.test(drawer.textContent ?? ''));
    await click(byText(drawer, 'button', 'No, incorrect'));
    await waitFor(() => /Confidence 5\/5 with an incorrect answer/.test(c.textContent ?? ''));
    const sig = (await getDb('demo').gapSignals.toArray()).filter((g) => g.kind === 'low_confidence' && g.strength === 1.5);
    expect(sig.map((g) => g.topicId)).toContain('t-cs220-strong');
  });

  it('requires confirmation before saving Practice Generator cards, then logs them with Undo', async () => {
    await seedDemo('assistant', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => tab(c, 'Practice Generator')));
    await click(await waitFor(() => byText(c, 'button', 'Practice questions on hash tables')));
    await click(await waitFor(() => c.querySelector('button[aria-label="Confidence 3 of 5"]')));
    await click(await waitFor(() => byText(c, 'button', 'Review flashcards to save')));
    const dialog = await waitFor(() => byText(c, 'h2', 'Confirm new flashcards')?.closest('dialog'));
    await waitFor(() => dialog.querySelectorAll('ul[aria-label="Proposed changes"] li').length === 4);
    expect(await getDb('demo').notes.filter((n) => n.title.startsWith('Practice:')).count()).toBe(0);
    await click(byText(dialog, 'button', 'Confirm'));
    const note = await waitFor(async () => (await getDb('demo').notes.toArray()).find((n) => n.title === 'Practice: hash tables'));
    expect(await getDb('demo').cards.where('noteId').equals(note.id).count()).toBe(4);
    const entry = (await getDb('demo').activity.toArray()).find((e) => e.rule === 'assistant.cards')!;
    expect(entry).toMatchObject({ origin: 'ai', module: 'assistant', undone: false });
    // Calibration view on the Assistant page.
    await flush();
    expect(byText(c, 'h3', 'Confidence calibration')).toBeTruthy();
  });

  it('Schedule Advisor proposes the rebalance and applies it only after Confirm', async () => {
    await seedDemo('assistant', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => tab(c, 'Schedule Advisor')));
    await click(await waitFor(() => byText(c, 'button', 'How should I prepare for Thursday?')));
    await click(await waitFor(() => c.querySelector('button[aria-label="Confidence 4 of 5"]')));
    await click(await waitFor(() => byText(c, 'button', 'Review schedule changes')));
    const dialog = await waitFor(() => byText(c, 'h2', 'Confirm schedule changes')?.closest('dialog'));
    await waitFor(() => dialog.querySelectorAll('ul[aria-label="Proposed changes"] li').length > 0);
    const lab = async () => (await getDb('demo').blocks.get('b-thu-cs201-lab4'))!.start;
    const before = await lab();
    await click(byText(dialog, 'button', 'Confirm'));
    await waitFor(async () => (await lab()) !== before);
    expect((await getDb('demo').activity.toArray()).find((e) => e.rule === 'assistant.schedule')).toMatchObject({ origin: 'ai' });
  });
});
