/**
 * Notebook corpus: ready sources with their segments (note sources read live
 * from the note), chunked per source and indexed with BM25.
 */
import type { Chunk, Note, Source, SourceSegment } from '@core/types';
import { buildIndex, chunkSegments, markdownToPlainText, noteToSegments, type Bm25Index } from '@core/search';

export interface Corpus {
  sources: Map<string, Source>;
  segments: Map<string, SourceSegment[]>;
  chunks: Chunk[];
  index: Bm25Index;
}

export function buildCorpus(sources: readonly Source[], segments: readonly SourceSegment[], notes: readonly Pick<Note, 'id' | 'title' | 'body'>[]): Corpus {
  const notesById = new Map(notes.map((n) => [n.id, n]));
  const bySource = new Map<string, SourceSegment[]>();
  for (const seg of segments) bySource.set(seg.sourceId, [...(bySource.get(seg.sourceId) ?? []), seg]);
  const ready = new Map<string, Source>();
  const segs = new Map<string, SourceSegment[]>();
  const chunks: Chunk[] = [];
  for (const s of [...sources].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (s.status !== 'ready') continue;
    let list: SourceSegment[];
    if (s.kind === 'note') {
      const n = s.noteId ? notesById.get(s.noteId) : undefined;
      if (!n) continue;
      list = noteToSegments(n, s.id);
      ready.set(s.id, { ...s, title: n.title });
    } else {
      list = (bySource.get(s.id) ?? []).sort((a, b) => a.idx - b.idx);
      // Web sections are stored as Markdown; read, search, and recall use readable text.
      if (s.kind === 'web') list = list.map((seg) => ({ ...seg, text: markdownToPlainText(seg.text) })).filter((seg) => seg.text);
      ready.set(s.id, s);
    }
    if (list.length === 0) continue;
    segs.set(s.id, list);
    chunks.push(...chunkSegments(list));
  }
  return { sources: ready, segments: segs, chunks, index: buildIndex(chunks) };
}

/** Plain text of a source, for Blurting, Feynman, and Audio Overview. */
export const sourceText = (segments: readonly SourceSegment[]): string => segments.map((s) => s.text).join('\n\n');
