/**
 * Version 1 interface smoke tests: each module page against the seeded Demo Student.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '@app/App';
import { getDb } from '@data/workspace';
import { byText, click, render, seedDemo, type, waitFor, type Harness } from '../uiHarness';

let h: Harness | null = null;
afterEach(() => {
  h?.unmount();
  h = null;
});

describe('Curriculum & Assessment', () => {
  it('lists courses, projects grades, and solves a target grade', async () => {
    await seedDemo('curriculum');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'h2', 'Data Structures'));
    expect(c.textContent).toContain('Grade Projection');
    expect(c.textContent).toContain('Lab 4: BST Implementation');
    expect(c.textContent).toContain('Syllabus topics');
    // CS201 graded: A2 91% (10) and midterm 78% (30) → current (910 + 2340) / 40 = 81.25%.
    expect(c.textContent).toContain('81.3%');

    await type(c.querySelector('input[aria-label="Target grade percentage"]'), '85');
    await waitFor(() => /Required average on the remaining/.test(c.textContent ?? ''));
    expect(byText(c, 'span', /^(Reachable|Not reachable|Secured)$/)).toBeTruthy();

    // A what-if value on the final changes the projection.
    await type(c.querySelector('input[aria-label="What-if percentage for Final Examination"]'), '100');
    await waitFor(() => /Clear what-if values/.test(c.textContent ?? ''));
  });

  it('toggles a syllabus topic as covered', async () => {
    await seedDemo('curriculum');
    h = await render(<App />);
    const box = await waitFor(() => h!.container.querySelector<HTMLInputElement>('input[aria-label="Mark AVL Trees and Rotations as covered"]'));
    expect(box.checked).toBe(false);
    await click(box);
    await waitFor(async () => (await getDb('demo').topics.get('t-cs201-avl'))?.covered);
    expect((await getDb('demo').topics.get('t-cs201-avl'))?.covered).toBe(true);
  });
});

describe('Academic Planner & Load Balancer', () => {
  it('shows OVERLOAD on the demo Thursday, previews a rebalance, applies it, and undoes it', async () => {
    await seedDemo('planner');
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'span', 'OVERLOAD'));
    const before = (await getDb('demo').blocks.toArray()).map((b) => `${b.id}@${b.start}`).sort();

    await click(byText(c, 'button', 'Rebalance'));
    await waitFor(() => byText(c, 'h2', 'Rebalance preview'));
    expect(c.textContent).toMatch(/Moved \(\d+\)/);
    await click(byText(c, 'button', 'Apply changes'));
    await waitFor(() => /Rebalance applied:/.test(c.textContent ?? ''));
    const after = (await getDb('demo').blocks.toArray()).map((b) => `${b.id}@${b.start}`).sort();
    expect(after).not.toEqual(before);

    await click(byText(c, 'button', 'Undo'));
    await waitFor(async () => !/Rebalance applied:/.test(c.textContent ?? ''));
    const restored = (await getDb('demo').blocks.toArray()).map((b) => `${b.id}@${b.start}`).sort();
    expect(restored).toEqual(before);
  });

  it('adds a task from the quick-add bar with highlighted tokens', async () => {
    await seedDemo('planner');
    h = await render(<App />);
    const c = h.container;
    const input = await waitFor(() => c.querySelector<HTMLInputElement>('input[aria-label="Quick add task"]'));
    await type(input, 'Write reflection #CS240 45m !1 friday 4pm');
    expect(c.querySelectorAll('[aria-hidden] span[class*="rounded-sm"]').length).toBe(4);
    await click(byText(c, 'button', 'Add task'));
    const t = await waitFor(async () => {
      const all = await getDb('demo').tasks.toArray();
      return all.find((x) => x.title === 'Write reflection');
    });
    expect(t).toMatchObject({ courseId: 'c-cs240', durationMin: 45, weight: 1, source: 'quickadd' });
  });

  it('edits a block through the accessible dialog', async () => {
    await seedDemo('planner');
    h = await render(<App />);
    const c = h.container;
    const block = await waitFor(() => c.querySelector<HTMLButtonElement>('button[aria-label^="Film: Oppenheimer"]'));
    await click(block);
    await waitFor(() => byText(c, 'h2', 'Edit block'));
    const pinned = byText(c, 'label', /The rebalancer will not move this block/)!.querySelector('input')!;
    await click(pinned);
    await click(byText(c, 'button', 'Save block'));
    await waitFor(async () => (await getDb('demo').blocks.get('b-thu-film'))?.pinned);
  });
});

describe('Focus Timer dock', () => {
  it('starts a session and records it', async () => {
    await seedDemo('planner');
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'button', /^Focus timer$/)));
    // The Demo Student's last micro-step is surfaced before the next session starts.
    await waitFor(() => /Continue from/.test(c.textContent ?? ''));
    const before = await getDb('demo').focusSessions.count();
    await click(byText(c, 'button', 'Start focus'));
    await waitFor(async () => (await getDb('demo').focusSessions.count()) === before + 1);
    await waitFor(() => byText(c, 'button', 'Pause'));
  });
});

describe('Knowledge Repository', () => {
  it('renders KaTeX and wikilinks, shows backlinks, and creates a note from an unresolved link', async () => {
    await seedDemo('knowledge');
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'button', /^CS220 Midterm Revision Plan/)));
    await waitFor(() => c.querySelector('.wikilink-unresolved'));
    expect(c.querySelector('.wikilink-unresolved')?.textContent).toBe('Pigeonhole Principle');

    await click(c.querySelector('.wikilink-unresolved'));
    const created = await waitFor(async () => (await getDb('demo').notes.toArray()).find((n) => n.title === 'Pigeonhole Principle'));
    expect(created.courseId).toBe('c-cs220');
    // The new note is now open, and the plan note appears in its backlinks.
    await waitFor(() => byText(c, 'button', 'CS220 Midterm Revision Plan') && /1 linking note/.test(c.textContent ?? ''));

    await click(byText(c, 'button', /^Eigenvalues and Eigenvectors/));
    await waitFor(() => c.querySelector('.katex'));
  });
});
