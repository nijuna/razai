/**
 * Notes: wikilinks and backlinks (design §5.6, requirement V1.5).
 * Card extraction (`==cloze==`, `Q::A`) is added in task 17.
 */
import type { ID, Note } from '../types';

export interface Wikilink {
  /** Target note title as written. */
  target: string;
  alias?: string;
  heading?: string;
  /** Offset of `[[` in the source text. */
  index: number;
  /** Full raw match, e.g. `[[Tree Traversals|inorder]]`. */
  raw: string;
}

export interface ResolvedLink extends Wikilink {
  noteId: ID;
}

const WIKILINK_RE = /\[\[([^\[\]\n|#]+?)(?:#([^\[\]\n|]+?))?(?:\|([^\[\]\n]+?))?\]\]/g;

/** Case-insensitive, whitespace-collapsed title key used for link resolution. */
export function normaliseTitle(title: string): string {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Replace fenced code blocks, inline code spans, and math with spaces of equal
 * length, so offsets into the original text stay valid.
 */
export function maskCode(md: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return md
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1?\2[^\n]*$|(?![\s\S]))/gm, blank)
    .replace(/\$\$[\s\S]*?\$\$/g, blank)
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, blank);
}

export function extractWikilinks(md: string): Wikilink[] {
  const masked = maskCode(md);
  const out: Wikilink[] = [];
  WIKILINK_RE.lastIndex = 0;
  for (let m = WIKILINK_RE.exec(masked); m; m = WIKILINK_RE.exec(masked)) {
    const target = m[1]!.trim();
    if (!target) continue;
    const link: Wikilink = { target, index: m.index, raw: md.slice(m.index, m.index + m[0].length) };
    const heading = m[2]?.trim();
    const alias = m[3]?.trim();
    if (heading) link.heading = heading;
    if (alias) link.alias = alias;
    out.push(link);
  }
  return out;
}

export function titleIndex(notes: readonly Pick<Note, 'id' | 'title'>[]): Map<string, ID> {
  const index = new Map<string, ID>();
  // Sort by ID so duplicate titles resolve deterministically.
  for (const n of [...notes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const key = normaliseTitle(n.title);
    if (key && !index.has(key)) index.set(key, n.id);
  }
  return index;
}

export function resolveLinks(
  links: readonly Wikilink[],
  notes: readonly Pick<Note, 'id' | 'title'>[],
): { resolved: ResolvedLink[]; unresolved: Wikilink[] } {
  const index = titleIndex(notes);
  const resolved: ResolvedLink[] = [];
  const unresolved: Wikilink[] = [];
  for (const l of links) {
    const id = index.get(normaliseTitle(l.target));
    if (id) resolved.push({ ...l, noteId: id });
    else unresolved.push(l);
  }
  return { resolved, unresolved };
}

export interface Backlink {
  fromNoteId: ID;
  fromTitle: string;
  /** Short surrounding text for context. */
  snippet: string;
}

/** Notes that link to `noteId`, with one snippet per linking note. */
export function findBacklinks(noteId: ID, notes: readonly Pick<Note, 'id' | 'title' | 'body'>[]): Backlink[] {
  const index = titleIndex(notes);
  const out: Backlink[] = [];
  for (const n of notes) {
    if (n.id === noteId) continue;
    const hit = extractWikilinks(n.body).find((l) => index.get(normaliseTitle(l.target)) === noteId);
    if (!hit) continue;
    out.push({ fromNoteId: n.id, fromTitle: n.title, snippet: snippetAround(n.body, hit.index, hit.raw.length) });
  }
  return out.sort((a, b) => a.fromTitle.localeCompare(b.fromTitle));
}

function snippetAround(text: string, index: number, length: number, radius = 60): string {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + length + radius);
  const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${s}${end < text.length ? '…' : ''}`;
}
export * from './cards';
