/**
 * Version 2 gate (task 21): with the server stopped (every fetch rejects), the
 * Demo Student's Notebook Chat, Blurting, Review, and Concept Graph all work.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@app/App';
import { getDb } from '@data/workspace';
import { byText, click, render, seedDemo, type, waitFor, type Harness } from '../uiHarness';

let h: Harness | null = null;
const fetchCalls: string[] = [];

beforeEach(() => {
  fetchCalls.length = 0;
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    fetchCalls.push(String(input));
    return Promise.reject(new TypeError('Failed to fetch'));
  });
});
afterEach(() => {
  h?.unmount();
  h = null;
  vi.unstubAllGlobals();
});

async function openNotebook() {
  await seedDemo('notebook');
  h = await render(<App />);
  const c = h.container;
  await waitFor(() => byText(c, 'h2', 'Sources'));
  return c;
}

const tab = (c: HTMLElement, label: string | RegExp) => byText(c, '[role="tab"]', label);
const selectSource = async (c: HTMLElement, title: string) => click(await waitFor(() => byText(c, 'ul[aria-label="Sources"] button', new RegExp(`^${title}`))));

describe('Source Notebook with the server stopped', () => {
  it('shows the server-unavailable state and still lists every Demo Student source', async () => {
    const c = await openNotebook();
    await waitFor(() => /Server unavailable/.test(c.textContent ?? ''));
    expect(fetchCalls.some((u) => u.endsWith('/api/health'))).toBe(true);
    for (const t of ['CS201 Lecture 7: Binary Search Trees', 'CS240 Lecture Notes: Virtual Memory', 'The Pigeonhole Principle: An Introduction', 'Hash Tables']) {
      expect(byText(c, 'ul[aria-label="Sources"] button', new RegExp(`^${t}`))).toBeTruthy();
    }
  });

  it('answers in Notebook Chat with cited excerpts, and a citation jumps to the transcript segment', async () => {
    const c = await openNotebook();
    await click(tab(c, 'Notebook Chat'));
    await type(c.querySelector('input[aria-label="Ask the selected sources"]'), 'successor of a node with two children');
    await click(byText(c, 'button', 'Ask'));
    const cite = await waitFor(() => c.querySelector<HTMLButtonElement>('button[aria-label^="Open citation [YouTube"]'));
    expect(c.textContent).toContain('Ranked excerpts (offline)');
    await click(cite);
    const current = await waitFor(() => c.querySelector('ol[aria-label$="text"] li[aria-current="true"]'));
    expect(current.textContent).toMatch(/successor/i);
    expect(cite.textContent).toBe(`[YouTube ${current.querySelector('button')!.textContent}]`);
    // The demo transcript has no video, so the reader says so instead of embedding one.
    expect(c.querySelector('iframe')).toBeNull();
    expect(c.textContent).toContain('No video is attached to this transcript');
  });

  it('scores a Blurting attempt and records Concept Gap signals', async () => {
    const c = await openNotebook();
    await selectSource(c, 'CS201 Lecture 7: Binary Search Trees');
    await click(tab(c, 'Blurting'));
    await click(await waitFor(() => byText(c, 'button', 'Hide source and start recall')));
    expect(c.textContent).not.toContain('The binary search tree property says');
    const gapsBefore = await getDb('demo').gapSignals.count();
    await type(c.querySelector('textarea[aria-label="Your recall"]'), 'Left subtree keys are smaller. Search goes left or right from the root. Deletion uses the successor.');
    await click(byText(c, 'button', 'Compare with source'));
    await waitFor(() => byText(c, 'h3', /^Recall score \d+%$/));
    await waitFor(() => /Attempt saved/.test(c.textContent ?? ''));
    expect(c.querySelector('mark[title="Recalled"]')).toBeTruthy();
    expect(c.querySelector('mark[title="Missed"]')).toBeTruthy();
    expect(await getDb('demo').blurts.where('sourceId').equals('s-yt-bst').count()).toBe(2);
    expect(await getDb('demo').gapSignals.count()).toBeGreaterThan(gapsBefore);
  });

  it('reviews a due flashcard with FSRS', async () => {
    const c = await openNotebook();
    await click(tab(c, /^Review/));
    await click(await waitFor(() => byText(c, 'button', 'Show answer')));
    const good = await waitFor(() => [...c.querySelectorAll<HTMLButtonElement>('[aria-label="Rate your recall"] button')].find((b) => b.textContent?.startsWith('Good')));
    const reviewsBefore = await getDb('demo').reviews.count();
    await click(good);
    await waitFor(async () => (await getDb('demo').reviews.count()) === reviewsBefore + 1);
  });

  it('saves a pasted transcript offline and makes it searchable', async () => {
    const c = await openNotebook();
    await click(byText(c, 'button', 'Add'));
    await click(tab(c, 'Paste transcript'));
    await type(c.querySelector('textarea'), '0:00 Welcome to heaps.\n2:15 A binary heap keeps the minimum at the root and supports heapify in linear time.');
    await type([...c.querySelectorAll('input')].find((i) => i.closest('div')?.textContent?.startsWith('Title')), 'Heaps lecture');
    await click(byText(c, 'button', 'Save transcript'));
    const src = await waitFor(async () => (await getDb('demo').sources.toArray()).find((s) => s.title === 'Heaps lecture'));
    expect(src.status).toBe('ready');
    await click(tab(c, 'Notebook Chat'));
    await type(c.querySelector('input[aria-label="Ask the selected sources"]'), 'heapify linear time');
    await click(byText(c, 'button', 'Ask'));
    await waitFor(() => c.querySelector('button[aria-label="Open citation [YouTube 2:15] in Heaps lecture"]'));
  });

  it('shows the Audio Overview script as text when no speech voices exist', async () => {
    const c = await openNotebook();
    await click(tab(c, 'Audio Overview'));
    await waitFor(() => /does not support speech synthesis|No speech voices/.test(c.textContent ?? ''));
    expect(c.textContent).toContain('This is a study briefing on');
  });
});

describe('Concept Graph and Concept Gaps with the server stopped', () => {
  it('lists Concept Gaps on the graph tab and opens a note from the node list', async () => {
    await seedDemo('knowledge');
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => tab(c, 'Concept Graph')));
    await waitFor(() => c.querySelector('canvas[role="img"]'));
    expect(c.querySelector('canvas')?.getAttribute('aria-label')).toMatch(/Concept Graph with \d+ nodes/);
    const gaps = byText(c, 'h3', 'Concept Gaps')!.closest('section')!;
    expect(gaps.textContent).toContain('Pigeonhole Principle');
    expect(gaps.textContent).toContain('AVL Trees and Rotations');
    await click(byText(c, 'details button', /^note\s*Hash Tables$/i));
    await waitFor(() => c.querySelector<HTMLInputElement>('input[aria-label="Note title"]')?.value === 'Hash Tables');
  });

  it('shows Concept Gaps for a course on the Curriculum page', async () => {
    await seedDemo('curriculum');
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'ul[aria-label="Courses"] button', /CS220/)));
    const card = await waitFor(() => byText(c, 'h3', 'Concept Gaps')?.closest('section'));
    await waitFor(() => /Pigeonhole Principle/.test(card.textContent ?? ''));
    expect(card.textContent).toMatch(/Assessed by Midterm Examination within 14 days/);
  });
});
