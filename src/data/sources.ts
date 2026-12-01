/**
 * Source persistence (V2.1). A source is stored as `ready` only with
 * non-empty extracted segments; failures are stored as `error` with the API
 * code and no segments, so nothing is ever analysed from a bare URL or filename.
 */
import type { ID, ISO, Note, Source, SourceSegment } from '@core/types';
import { parseTranscriptText } from '@core/search';
import { parseYoutubeVideoId, type ApiErrorCode, type PdfIntakeResponse, type WebIntakeResponse, type YoutubeResponse } from '@shared/api';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

const newId = (): string => crypto.randomUUID();

export interface SourceMeta {
  id?: ID;
  title?: string;
  courseId?: ID;
  topicIds?: ID[];
}

async function saveReady(db: RazaiDB, source: Omit<Source, 'createdAt' | 'updatedAt' | 'status'>, segments: Omit<SourceSegment, 'sourceId' | 'idx'>[], now: ISO): Promise<Source> {
  const nonEmpty = segments.filter((s) => s.text.trim());
  if (nonEmpty.length === 0) throw new Error('A source needs extracted text.');
  const existing = await db.sources.get(source.id);
  const full: Source = { ...source, status: 'ready', createdAt: existing?.createdAt ?? now, updatedAt: now };
  delete full.error;
  await write(db, () =>
    db.transaction('rw', [db.sources, db.segments], async () => {
      await db.segments.where('sourceId').equals(source.id).delete();
      await db.sources.put(full);
      await db.segments.bulkPut(nonEmpty.map((s, idx) => ({ ...s, sourceId: source.id, idx })));
    }),
  );
  return full;
}

export function saveWebSource(db: RazaiDB, r: WebIntakeResponse, meta: SourceMeta, now: ISO): Promise<Source> {
  return saveReady(
    db,
    { id: meta.id ?? newId(), kind: 'web', title: meta.title?.trim() || r.title, url: r.url, courseId: meta.courseId, topicIds: meta.topicIds ?? [] },
    r.sections.map((s) => ({ text: s.text, locator: { kind: 'section', heading: s.heading } })),
    now,
  );
}

export function savePdfSource(db: RazaiDB, r: PdfIntakeResponse, filename: string, meta: SourceMeta, now: ISO): Promise<Source> {
  const fallback = filename.replace(/\.pdf$/i, '').trim() || 'PDF document';
  return saveReady(
    db,
    { id: meta.id ?? newId(), kind: 'pdf', title: meta.title?.trim() || r.title || fallback, courseId: meta.courseId, topicIds: meta.topicIds ?? [] },
    r.pages.map((p) => ({ text: p.text, locator: { kind: 'page', page: p.page } })),
    now,
  );
}

export function saveYoutubeSource(db: RazaiDB, r: YoutubeResponse, meta: SourceMeta, now: ISO): Promise<Source> {
  return saveReady(
    db,
    { id: meta.id ?? newId(), kind: 'youtube', title: meta.title?.trim() || `YouTube lecture ${r.videoId}`, url: r.url, courseId: meta.courseId, topicIds: meta.topicIds ?? [] },
    r.segments.map((s) => ({ text: s.text, locator: { kind: 'time', startSec: s.startSec } })),
    now,
  );
}

/** "Paste transcript": works offline. Timestamps are used only when present in the text. */
export function saveTranscriptSource(db: RazaiDB, text: string, meta: SourceMeta & { url?: string }, now: ISO): Promise<Source> {
  const parsed = parseTranscriptText(text);
  const videoId = meta.url ? parseYoutubeVideoId(meta.url) : null;
  return saveReady(
    db,
    {
      id: meta.id ?? newId(),
      kind: 'youtube',
      title: meta.title?.trim() || 'Pasted transcript',
      ...(videoId ? { url: `https://www.youtube.com/watch?v=${videoId}` } : {}),
      courseId: meta.courseId,
      topicIds: meta.topicIds ?? [],
    },
    parsed.segments.map((s, i) =>
      s.startSec !== undefined ? { text: s.text, locator: { kind: 'time', startSec: s.startSec } } : { text: s.text, locator: { kind: 'section', heading: `¶${i + 1}` } },
    ),
    now,
  );
}

/** A note as a Notebook source. Its text is read live from the note, so edits are always indexed. */
export async function addNoteSource(db: RazaiDB, note: Pick<Note, 'id' | 'title' | 'courseId' | 'topicIds'>, now: ISO): Promise<Source> {
  const existing = await db.sources.filter((s) => s.kind === 'note' && s.noteId === note.id).first();
  if (existing) return existing;
  const s: Source = {
    id: `src-note-${note.id}`,
    kind: 'note',
    title: note.title,
    noteId: note.id,
    courseId: note.courseId,
    topicIds: [...note.topicIds],
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };
  await write(db, () => db.sources.put(s));
  return s;
}

/** Record a failed import so the user sees it, with no segments. */
export async function saveFailedSource(
  db: RazaiDB,
  failed: { id?: ID; kind: Source['kind']; title: string; url?: string; courseId?: ID },
  code: ApiErrorCode,
  now: ISO,
): Promise<Source> {
  const id = failed.id ?? newId();
  const existing = await db.sources.get(id);
  const s: Source = {
    id,
    kind: failed.kind,
    title: failed.title,
    ...(failed.url ? { url: failed.url } : {}),
    courseId: failed.courseId ?? existing?.courseId,
    topicIds: existing?.topicIds ?? [],
    status: 'error',
    error: code,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await write(db, () =>
    db.transaction('rw', [db.sources, db.segments], async () => {
      await db.segments.where('sourceId').equals(id).delete();
      await db.sources.put(s);
    }),
  );
  return s;
}

export async function deleteSource(db: RazaiDB, id: ID): Promise<void> {
  await write(db, () =>
    db.transaction('rw', [db.sources, db.segments, db.blurts], async () => {
      await db.segments.where('sourceId').equals(id).delete();
      await db.blurts.where('sourceId').equals(id).delete();
      await db.sources.delete(id);
    }),
  );
}
