/**
 * Flashcard extraction from notes (design §5.6, requirement V2.3).
 *   `==answer==` anywhere in a line → one cloze card per span
 *   `Question::Answer` on one line → one basic card
 * Fenced code, inline code, and display math are ignored. IDs are a stable
 * hash of the note, card kind, and normalised front, so re-parsing an
 * unchanged note keeps review history attached.
 */
import type { Card, ID, Note } from '../types';
import { maskCode } from './index';

export type ExtractedCard = Pick<Card, 'id' | 'noteId' | 'kind' | 'front' | 'back' | 'topicIds'>;

const CLOZE_RE = /==(?=\S)([^=\n]*?\S)==/g;
const BASIC_RE = /^(.+?)::(.+)$/;
export const CLOZE_BLANK = '[…]';

/** cyrb53: a fast, well-distributed 53-bit string hash. */
export function hash53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const normalise = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** Strip list markers, heading hashes, and blockquote markers from a line. */
const cleanLine = (s: string) => s.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, '').trim();

export const cardId = (noteId: ID, kind: Card['kind'], front: string): string => `card-${hash53(`${noteId}\u0000${kind}\u0000${normalise(front)}`)}`;

export function extractCards(note: Pick<Note, 'id' | 'body' | 'topicIds'>): ExtractedCard[] {
  const masked = maskCode(note.body).split('\n');
  const lines = note.body.split('\n');
  const out: ExtractedCard[] = [];
  const seen = new Set<string>();
  const push = (kind: Card['kind'], front: string, back: string) => {
    const id = cardId(note.id, kind, front);
    if (seen.has(id) || !front.trim() || !back.trim()) return;
    seen.add(id);
    out.push({ id, noteId: note.id, kind, front, back, topicIds: [...note.topicIds] });
  };
  lines.forEach((original, i) => {
    const m = masked[i] ?? '';
    // Spans live in the masked line, so code never yields cards; text comes from the original.
    const spans = [...m.matchAll(CLOZE_RE)].map((x) => ({ start: x.index, end: x.index + x[0].length, answer: x[1]! }));
    spans.forEach((span, k) => {
      let line = '';
      let cursor = 0;
      spans.forEach((s, j) => {
        line += original.slice(cursor, s.start) + (j === k ? CLOZE_BLANK : original.slice(s.start + 2, s.end - 2));
        cursor = s.end;
      });
      line += original.slice(cursor);
      push('cloze', cleanLine(line), span.answer.trim());
    });
    const basic = BASIC_RE.exec(m);
    if (basic && !m.includes('://')) {
      const sep = m.indexOf('::');
      push('basic', cleanLine(original.slice(0, sep)), original.slice(sep + 2).trim());
    }
  });
  return out;
}
