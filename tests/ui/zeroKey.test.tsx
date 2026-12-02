/**
 * Zero-key integration (Task 27.2, design §12): with every network request
 * rejected and no API key stored, every deterministic workflow works on the
 * Demo Student, and each AI-capable feature falls back explicitly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import ICAL from 'ical.js';
import { App } from '@app/App';
import { getDb } from '@data/workspace';
import { projectGrade } from '@core/grade';
import { loadsFor, runRebalance } from '@core/rules';
import { rankedExcerpts } from '@core/search';
import { diffRecall, extractKeyTerms } from '@core/recall';
import { buildConceptGraph, detectConceptGaps } from '@core/graph';
import { dueCards } from '@core/fsrs';
import { dayRange } from '@core/time';
import { loadSnapshot, dispatch } from '@data/events';
import { buildCorpus, sourceText } from '@data/corpus';
import { saveBlurtAttempt } from '@data/recall';
import { recordReview } from '@data/cards';
import { applyRebalance } from '@data/planner';
import { buildIcs } from '@data/export/ics';
import { buildZip } from '@data/export/zip';
import { buildBackup } from '@data/export/backup';
import { answer } from '@data/assistant';
import { activeAi } from '@data/ai';
import type { AssistantMode } from '@core/types';
import { byText, click, render, seedDemo, type, waitFor, type Harness } from '../uiHarness';

const TZ = 'UTC';
const requests: string[] = [];
let h: Harness | null = null;

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    requests.push(String(input));
    return Promise.reject(new TypeError('Failed to fetch'));
  });
});
afterEach(() => {
  h?.unmount();
  h = null;
  vi.unstubAllGlobals();
});

describe('every deterministic workflow with zero keys and no network (design §12)', () => {
  it('runs projection, CLI, rebalance, BM25, Blurting, review, graph, leisure rules, .ics, and .zip', async () => {
    await seedDemo('planner', undefined, TZ);
    const db = getDb('demo');
    expect(await db.secrets.count()).toBe(0);
    expect(await activeAi(db)).toBeNull();
    const now = new Date().toISOString();
    const s = await loadSnapshot(db, now);

    // Grade Projection & What-If
    const cs201 = s.assessments.filter((a) => a.courseId === 'c-cs201');
    const p = projectGrade(cs201, s.courses.find((c) => c.id === 'c-cs201')!.gradeScale, { targetPct: 85 });
    expect(p.currentPct).toBeCloseTo(81.25, 6);
    expect(p.requiredOnRemainingPct).toBeGreaterThan(0);

    // Cognitive Load Index and the EDF rebalancer
    const anchor = String((await db.meta.get('demoAnchorMonday'))!.value);
    const thursday = dayRange(anchor, 4)[3]!;
    expect(loadsFor(s, [thursday])[0]!.band).toBe('OVERLOAD');
    const result = runRebalance(s);
    const { entry } = await applyRebalance(db, result, { now });
    expect(entry.rule).toBe('planner.rebalance');
    expect(loadsFor(await loadSnapshot(db, now), [thursday])[0]!.band).not.toBe('OVERLOAD');

    // BM25 source-grounded retrieval with citations
    const corpus = buildCorpus(await db.sources.toArray(), await db.segments.toArray(), s.notes);
    const ex = rankedExcerpts(corpus.index, 'translation lookaside buffer', corpus.sources, { segments: corpus.segments });
    expect(ex[0]!.citation).toBe('[PDF p.3]');

    // Blurting diff → Concept Gap signal through the rules
    const segs = corpus.segments.get('s-web-pigeonhole')!;
    const diff = diffRecall(extractKeyTerms(sourceText(segs), { topics: s.topics.filter((t) => t.courseId === 'c-cs220') }), 'More items than boxes.');
    const blurt = await saveBlurtAttempt(db, { sourceId: 's-web-pigeonhole', topicIds: ['t-cs220-pigeonhole'], recallText: 'More items than boxes.', diff, courseId: 'c-cs220' }, now);
    expect(blurt.entries.map((e) => e.rule)).toEqual(['recall.blurtToGaps']);

    // FSRS review
    const due = dueCards((await loadSnapshot(db, now)).cards, now);
    expect(due.length).toBeGreaterThan(0);
    const reviewed = await recordReview(db, due[0]!.id, 1, now);
    expect(reviewed!.fsrs.reps).toBeGreaterThan(due[0]!.fsrs.reps);

    // Concept Graph and gaps
    const s2 = await loadSnapshot(db, now);
    const graph = buildConceptGraph({ notes: s2.notes, sources: await db.sources.toArray(), topics: s2.topics });
    const gaps = detectConceptGaps({ topics: s2.topics, graph, gapSignals: s2.gapSignals, assessments: s2.assessments, now });
    expect(gaps.map((g) => g.topicId)).toEqual(expect.arrayContaining(['t-cs220-pigeonhole', 't-cs201-avl']));

    // Leisure rules (live match protection)
    await db.recovery.update('r-match-2', { pinned: true, updatedAt: now });
    const pinned = await dispatch(db, [{ type: 'RecoveryPinned', itemId: 'r-match-2' }], { now });
    expect(pinned[0]!.rule).toBe('leisure.protectLiveMatch');

    // Exports
    const ics = await buildIcs(db, now);
    expect(new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent').length).toBe(await db.blocks.count());
    const zip = unzipSync(await buildZip(db, now));
    expect(strFromU8(zip['razai-workspace/notes/hash-tables.md']!)).toContain('load factor');
    expect(JSON.stringify(await buildBackup(db, now)).length).toBeGreaterThan(1000);

    // Nothing above needed the network.
    expect(requests).toEqual([]);
  });

  it('answers all four Study Assistant modes deterministically without a key', async () => {
    await seedDemo('assistant', undefined, TZ);
    const db = getDb('demo');
    const prompts: Record<AssistantMode, string> = {
      socratic: 'binary search tree successor',
      simplifier: 'page table and TLB',
      practice: 'virtual memory page fault',
      schedule: 'plan my week',
    };
    for (const mode of Object.keys(prompts) as AssistantMode[]) {
      const r = await answer(db, mode, prompts[mode], { demo: false, onText: () => {} });
      expect('error' in r).toBe(false);
      if ('error' in r) continue;
      expect(r.source).toBe('offline');
      expect(r.response.length).toBeGreaterThan(20);
      if (mode === 'socratic') expect(r.prompt).toBeTruthy();
      if (mode === 'practice') expect(r.proposal?.kind).toBe('cards');
      if (mode === 'schedule') expect(r.response).toMatch(/capacity|OVERLOAD|HIGH|threshold/);
    }
    expect(requests).toEqual([]);
  });
});

describe('explicit fallbacks in the interface', () => {
  it('Notebook Chat answers with offline ranked excerpts', async () => {
    await seedDemo('notebook', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, '[role="tab"]', 'Notebook Chat')));
    await type(c.querySelector('input[aria-label="Ask the selected sources"]'), 'pigeonhole containers contradiction');
    await click(byText(c, 'button', 'Ask'));
    await waitFor(() => byText(c, 'p', 'Ranked excerpts (offline)'));
    expect(c.textContent).toContain('Answers are ranked excerpts from your sources; nothing is generated.');
    expect(c.querySelector('button[aria-label^="Open citation [Web §"]')).toBeTruthy();
  });

  it('every Study Assistant mode shows an offline answer for free text', async () => {
    await seedDemo('assistant', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await waitFor(() => byText(c, 'span', /No API key/));
    for (const [label, prompt] of [
      ['Socratic Examiner', 'binary search tree successor'],
      ['Concept Simplifier', 'page table and TLB'],
      ['Practice Generator', 'virtual memory page fault'],
      ['Schedule Advisor', 'plan my week'],
    ] as const) {
      await click(byText(c, '[role="tab"]', label));
      await type(c.querySelector('textarea[aria-label^="Ask the"]'), prompt);
      await click(byText(c, 'button', 'Ask'));
      await click(await waitFor(() => c.querySelector('button[aria-label="Confidence 3 of 5"]')));
      await waitFor(() => byText(c, 'span', 'Offline answer'));
    }
  });

  it('Audio Overview shows the script as text when the browser has zero voices', async () => {
    const speechSynthesis = { getVoices: () => [], speak: vi.fn(), cancel: vi.fn(), addEventListener: () => {}, removeEventListener: () => {} };
    vi.stubGlobal('speechSynthesis', speechSynthesis);
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    await seedDemo('notebook', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, '[role="tab"]', 'Audio Overview')));
    await waitFor(() => /No speech voices are available in this browser/.test(c.textContent ?? ''), 10_000);
    expect(c.textContent).toContain('This is a study briefing on');
    expect(byText(c, 'button', 'Play')).toBeUndefined();
    expect(speechSynthesis.speak).not.toHaveBeenCalled();
  });

  it('a failed web import is stored with status error, shown with its code, and can be deleted', async () => {
    // The server is reachable, but the page fetch fails upstream.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/health')) return new Response(JSON.stringify({ ok: true, version: 'test' }), { status: 200 });
      return new Response(JSON.stringify({ ok: false, error: { code: 'FETCH_TIMEOUT', message: 'The page took too long to respond.', retryable: true } }), { status: 504 });
    });
    await seedDemo('notebook', undefined, TZ);
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'button', 'Add')));
    await click(await waitFor(() => byText(c, '[role="tab"]', 'Web page')));
    await type(c.querySelector('input[type="url"]'), 'https://slow.example/article');
    await waitFor(() => !byText(c, 'button', 'Import')?.hasAttribute('disabled'));
    await click(byText(c, 'button', 'Import'));
    await waitFor(() => /The page took too long to respond/.test(c.textContent ?? ''));
    const stored = await waitFor(async () => (await getDb('demo').sources.toArray()).find((s) => s.url === 'https://slow.example/article'));
    expect(stored).toMatchObject({ status: 'error', error: 'FETCH_TIMEOUT', kind: 'web' });
    expect(await getDb('demo').segments.where('sourceId').equals(stored.id).count()).toBe(0);
    await click(byText(c, 'button', 'Cancel'));
    // The failed source is listed with its code, and its Delete button is always visible.
    await waitFor(() => byText(c, 'ul[aria-label="Sources"] span', 'FETCH_TIMEOUT'));
    await click(c.querySelector('button[aria-label="Delete https://slow.example/article"]'));
    await waitFor(async () => !(await getDb('demo').sources.get(stored.id)));
  });
});

describe('Notebook reader', () => {
  it('shows web sections as readable text without Markdown link URLs', async () => {
    await seedDemo('notebook', undefined, TZ);
    const db = getDb('demo');
    await db.segments.put({ sourceId: 's-web-pigeonhole', idx: 3, text: 'Further reading: [Pigeonhole proofs](https://proofs.example/pigeonhole) and **strong** results.', locator: { kind: 'section', heading: 'Further reading' } });
    h = await render(<App />);
    const c = h.container;
    await click(await waitFor(() => byText(c, 'ul[aria-label="Sources"] button', /^The Pigeonhole Principle/)));
    const reader = await waitFor(() => c.querySelector('ol[aria-label$="text"]'));
    await waitFor(() => /Further reading: Pigeonhole proofs and strong results\./.test(reader.textContent ?? ''));
    expect(reader.textContent).not.toContain('https://proofs.example');
    expect(reader.textContent).not.toContain('**');
  });
});
