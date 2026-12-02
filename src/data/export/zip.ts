/**
 * 1-click `.zip` Markdown workspace export (V3.4). `fflate` is imported
 * dynamically so it stays out of the initial bundle. Secrets are never read.
 */
import { formatTimestamp } from '@core/search';
import type { SegmentLocator } from '@core/types';
import type { RazaiDB } from '../db';

export function slugify(title: string, fallback = 'untitled'): string {
  const s = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return s || fallback;
}

/** Unique file names: a second "Notes" becomes `notes-2.md`. */
function uniqueName(used: Set<string>, base: string): string {
  let name = `${base}.md`;
  for (let i = 2; used.has(name); i++) name = `${base}-${i}.md`;
  used.add(name);
  return name;
}

const locatorText = (l: SegmentLocator) => (l.kind === 'time' ? `[${formatTimestamp(l.startSec)}]` : l.kind === 'page' ? `Page ${l.page}` : l.heading);

export interface ZipEntries {
  [path: string]: string;
}

export async function buildMarkdownEntries(db: RazaiDB, now: string): Promise<ZipEntries> {
  const [notes, sources, segments, courses] = await Promise.all([db.notes.toArray(), db.sources.toArray(), db.segments.toArray(), db.courses.toArray()]);
  const courseCode = new Map(courses.map((c) => [c.id, c.code]));
  const entries: ZipEntries = {};
  const usedNotes = new Set<string>();
  for (const n of [...notes].sort((a, b) => a.title.localeCompare(b.title))) {
    const front = ['---', `title: ${JSON.stringify(n.title)}`, ...(n.courseId ? [`course: ${courseCode.get(n.courseId) ?? n.courseId}`] : []), `updated: ${n.updatedAt}`, '---', ''];
    entries[`notes/${uniqueName(usedNotes, slugify(n.title))}`] = `${front.join('\n')}${n.body.endsWith('\n') ? n.body : `${n.body}\n`}`;
  }
  const usedSources = new Set<string>();
  for (const s of [...sources].sort((a, b) => a.title.localeCompare(b.title))) {
    if (s.status !== 'ready' || s.kind === 'note') continue;
    const segs = segments.filter((x) => x.sourceId === s.id).sort((a, b) => a.idx - b.idx);
    const lines = [`# ${s.title}`, '', `Type: ${s.kind}`, ...(s.url ? [`Source: ${s.url}`] : []), ''];
    let lastHeading = '';
    for (const seg of segs) {
      if (seg.locator.kind === 'section') {
        if (seg.locator.heading && seg.locator.heading !== lastHeading) lines.push(`## ${seg.locator.heading}`, '');
        lastHeading = seg.locator.heading;
        lines.push(seg.text, '');
      } else lines.push(`**${locatorText(seg.locator)}** ${seg.text}`, '');
    }
    entries[`sources/${uniqueName(usedSources, slugify(s.title))}`] = lines.join('\n');
  }
  entries['README.md'] = `# Razai workspace export\n\nExported ${now}.\n\n- \`notes/\`: ${notes.length} Markdown notes with KaTeX math and [[wikilinks]].\n- \`sources/\`: ${Object.keys(entries).filter((k) => k.startsWith('sources/')).length} source transcripts and texts.\n\nAPI keys are never included.\n`;
  return entries;
}

export async function buildZip(db: RazaiDB, now: string): Promise<Uint8Array> {
  const [{ zipSync, strToU8 }, entries] = await Promise.all([import('fflate'), buildMarkdownEntries(db, now)]);
  const mtime = new Date(now);
  const files: Record<string, [Uint8Array, { mtime: Date }]> = {};
  for (const [path, text] of Object.entries(entries)) files[`razai-workspace/${path}`] = [strToU8(text), { mtime }];
  return zipSync(files, { level: 6 });
}
