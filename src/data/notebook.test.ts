import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { rankedExcerpts } from '@core/search';
import { diffRecall, extractKeyTerms } from '@core/recall';
import { getDb, releaseDb } from './workspace';
import { loadDemoStudent } from './seed/loadDemo';
import { addNoteSource, deleteSource, saveFailedSource, saveTranscriptSource, saveWebSource } from './sources';
import { buildCorpus, sourceText } from './corpus';
import { recordReview, syncCardsForNote, syncReviewTasks } from './cards';
import { saveBlurtAttempt } from './recall';
import { api } from './api';

const NOW = '2026-10-26T03:00:00.000Z';
const TZ = 'Asia/Karachi';

async function fresh(id: 'user' | 'demo' = 'user') {
  releaseDb(id);
  await Dexie.delete(`razai-${id}`);
  return getDb(id);
}

describe('source persistence', () => {
  beforeEach(async () => void (await fresh()));

  it('stores web sections as segments and replaces a failed import on retry', async () => {
    const db = getDb('user');
    const failed = await saveFailedSource(db, { kind: 'web', title: 'https://news.example/a', url: 'https://news.example/a' }, 'FETCH_TIMEOUT', NOW);
    expect(failed).toMatchObject({ status: 'error', error: 'FETCH_TIMEOUT' });
    expect(await db.segments.where('sourceId').equals(failed.id).count()).toBe(0);

    const ok = await saveWebSource(
      db,
      { ok: true, url: 'https://news.example/a', title: 'Pigeonhole', markdown: '...', sections: [{ heading: '', text: 'Intro.' }, { heading: 'Proof', text: 'By contradiction.' }] },
      { id: failed.id },
      NOW,
    );
    expect(ok.status).toBe('ready');
    expect(ok.error).toBeUndefined();
    expect((await db.segments.where('sourceId').equals(ok.id).sortBy('idx')).map((s) => s.locator)).toEqual([
      { kind: 'section', heading: '' },
      { kind: 'section', heading: 'Proof' },
    ]);
    await deleteSource(db, ok.id);
    expect(await db.sources.count()).toBe(0);
    expect(await db.segments.count()).toBe(0);
  });

  it('never stores a ready source without text', async () => {
    const db = getDb('user');
    await expect(saveWebSource(db, { ok: true, url: 'https://x.example', title: 'x', markdown: '', sections: [{ heading: 'a', text: '   ' }] }, {}, NOW)).rejects.toThrow();
    expect(await db.sources.count()).toBe(0);
  });

  it('parses pasted transcripts with and without timestamps', async () => {
    const db = getDb('user');
    const timed = await saveTranscriptSource(db, '0:00 Welcome\n14:22 AVL trees rebalance.', { title: 'L7', url: 'https://youtu.be/dQw4w9WgXcQ' }, NOW);
    expect(timed.url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect((await db.segments.where('sourceId').equals(timed.id).sortBy('idx'))[1]!.locator).toEqual({ kind: 'time', startSec: 862 });
    const plain = await saveTranscriptSource(db, 'First paragraph.\n\nSecond paragraph.', { title: 'Notes' }, NOW);
    expect(plain.url).toBeUndefined();
    expect((await db.segments.where('sourceId').equals(plain.id).sortBy('idx')).map((s) => s.locator)).toEqual([
      { kind: 'section', heading: '¶1' },
      { kind: 'section', heading: '¶2' },
    ]);
  });
});

describe('Demo Student Notebook corpus', () => {
  beforeEach(async () => {
    await fresh('demo');
    await loadDemoStudent(NOW, TZ);
  });

  it('indexes every ready source, including live note sources, and answers offline with citations', async () => {
    const db = getDb('demo');
    const corpus = buildCorpus(await db.sources.toArray(), await db.segments.toArray(), await db.notes.toArray());
    expect([...corpus.sources.keys()].sort()).toEqual(['s-pdf-vm', 's-web-pigeonhole', 's-yt-bst', 's-yt-eigen', 'src-note-n-hash', 'src-note-n-induction']);
    const r = rankedExcerpts(corpus.index, 'successor of a node with two children', corpus.sources);
    expect(r[0]!.sourceId).toBe('s-yt-bst');
    expect(r[0]!.citation).toMatch(/^\[YouTube \d+:\d{2}\]$/);
    const pdf = rankedExcerpts(corpus.index, 'translation lookaside buffer', corpus.sources);
    expect(pdf[0]!.citation).toBe('[PDF p.3]');
    const note = rankedExcerpts(corpus.index, 'load factor rehash', corpus.sources);
    expect(note[0]!.citation).toBe('[[Hash Tables]]');
    const web = rankedExcerpts(corpus.index, 'contradiction containers', corpus.sources, { sourceIds: ['s-web-pigeonhole'] });
    expect(web[0]!.citation).toBe('[Web §Proof technique]');
  });

  it('reflects note edits in a note source without re-importing', async () => {
    const db = getDb('demo');
    await db.notes.update('n-hash', { body: 'Cuckoo hashing uses two tables.' });
    const corpus = buildCorpus(await db.sources.toArray(), await db.segments.toArray(), await db.notes.toArray());
    expect(rankedExcerpts(corpus.index, 'cuckoo', corpus.sources)[0]!.sourceId).toBe('src-note-n-hash');
  });

  it('adds a note as a source only once', async () => {
    const db = getDb('demo');
    const note = (await db.notes.get('n-bst'))!;
    const a = await addNoteSource(db, note, NOW);
    const b = await addNoteSource(db, note, NOW);
    expect(a.id).toBe(b.id);
    expect(await db.sources.filter((s) => s.noteId === 'n-bst').count()).toBe(1);
  });

  it('creates FSRS review tasks for the Planner and reconciles them after reviews', async () => {
    const db = getDb('demo');
    const tasks = await db.tasks.filter((t) => t.source === 'fsrs').toArray();
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((t) => t.id.startsWith('fsrs-') && t.weight === 1)).toBe(true);
    // Idempotent.
    await syncReviewTasks(db, NOW, TZ);
    expect(await db.tasks.filter((t) => t.source === 'fsrs').count()).toBe(tasks.length);
    // Reviewing every card as Easy clears the near-term review load.
    const later = '2026-10-26T04:00:00.000Z';
    for (const c of await db.cards.toArray()) if (Date.parse(c.fsrs.due) <= Date.parse(later) + 7 * 86_400_000) await recordReview(db, c.id, 4, later);
    await syncReviewTasks(db, later, TZ);
    expect((await db.tasks.filter((t) => t.source === 'fsrs').toArray()).length).toBeLessThan(tasks.length);
    expect(await db.reviews.count()).toBeGreaterThan(0);
  });

  it('saves a Blurting attempt with gap signals', async () => {
    const db = getDb('demo');
    const segs = await db.segments.where('sourceId').equals('s-yt-bst').sortBy('idx');
    const topics = await db.topics.where('courseId').equals('c-cs201').toArray();
    const terms = extractKeyTerms(sourceText(segs), { topics });
    const diff = diffRecall(terms, 'Left smaller, right larger.');
    const before = await db.gapSignals.count();
    const { attempt, entries } = await saveBlurtAttempt(db, { sourceId: 's-yt-bst', topicIds: ['t-cs201-bst'], recallText: 'Left smaller, right larger.', diff, courseId: 'c-cs201' }, NOW);
    expect(attempt.missed.length).toBeGreaterThan(0);
    expect(entries.map((e) => e.rule)).toEqual(['recall.blurtToGaps']);
    expect(await db.gapSignals.count()).toBeGreaterThan(before);
  });
});

describe('card sync', () => {
  beforeEach(async () => void (await fresh()));

  it('keeps review state for unchanged cards and removes deleted ones', async () => {
    const db = getDb('user');
    const note = { id: 'n', body: 'A ==heap== is a tree.\nQ::A', topicIds: [] };
    expect(await syncCardsForNote(db, note, NOW)).toEqual({ added: 2, removed: 0 });
    const heap = (await db.cards.toArray()).find((c) => c.kind === 'cloze')!;
    await recordReview(db, heap.id, 3, NOW);
    const reviewed = (await db.cards.get(heap.id))!;
    expect(reviewed.fsrs.reps).toBe(1);
    expect(await syncCardsForNote(db, { ...note, body: 'A ==heap== is a tree.' }, NOW)).toEqual({ added: 0, removed: 1 });
    expect((await db.cards.get(heap.id))!.fsrs).toEqual(reviewed.fsrs);
  });
});

describe('api client', () => {
  it('reports an unreachable server as FETCH_FAILED without throwing', async () => {
    const r = await api.health({ fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(r).toMatchObject({ ok: false, error: { code: 'FETCH_FAILED', retryable: true } });
  });

  it('passes server error envelopes through and rejects malformed success bodies', async () => {
    const envelope = { ok: false, error: { code: 'READABILITY_EMPTY', message: 'No readable article text was found on this page.', retryable: false } };
    const res = (body: unknown, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    expect(await api.intakeWeb('https://x.example', { fetchImpl: res(envelope, 422) })).toEqual({ ok: false, error: envelope.error });
    const bad = await api.intakeWeb('https://x.example', { fetchImpl: res({ ok: true, title: 'x', sections: [] }) });
    expect(bad.ok).toBe(false);
    const proxyDown = await api.health({ fetchImpl: () => Promise.resolve(new Response('Bad gateway', { status: 502 })) });
    expect(proxyDown).toMatchObject({ ok: false, error: { code: 'FETCH_FAILED' } });
  });
});
