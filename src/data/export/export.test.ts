import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { unzipSync, strFromU8 } from 'fflate';
import ICAL from 'ical.js';
import { getDb, releaseDb } from '../workspace';
import { loadDemoStudent } from '../seed/loadDemo';
import { buildZip, buildMarkdownEntries, slugify } from './zip';
import { buildBackup, parseBackup, restoreBackup } from './backup';
import { buildIcs } from './ics';

const NOW = '2026-10-26T03:00:00.000Z';

describe('exports', () => {
  beforeEach(async () => {
    releaseDb('demo');
    await Dexie.delete('razai-demo');
    await loadDemoStudent(NOW, 'Asia/Karachi');
    await getDb('demo').secrets.put({ provider: 'openai', key: 'sk-SECRET-never-exported' });
  });

  it('zips notes and source transcripts as slug-named Markdown without secrets', async () => {
    const zip = unzipSync(await buildZip(getDb('demo'), NOW));
    const names = Object.keys(zip);
    expect(names).toContain('razai-workspace/notes/binary-search-trees.md');
    expect(names).toContain('razai-workspace/sources/cs201-lecture-7-binary-search-trees.md');
    expect(names).toContain('razai-workspace/sources/cs240-lecture-notes-virtual-memory.md');
    expect(names.filter((n) => n.startsWith('razai-workspace/notes/'))).toHaveLength(8);
    const bst = strFromU8(zip['razai-workspace/notes/binary-search-trees.md']!);
    expect(bst).toMatch(/^---\ntitle: "Binary Search Trees"\ncourse: CS201/);
    expect(bst).toContain('==linked list==');
    expect(strFromU8(zip['razai-workspace/sources/cs201-lecture-7-binary-search-trees.md']!)).toContain('**[14:22]** This is the motivation');
    for (const f of Object.values(zip)) expect(strFromU8(f)).not.toContain('sk-SECRET');
  });

  it('slugifies titles and de-duplicates names', async () => {
    expect(slugify('Gödel, Escher, Bach!')).toBe('godel-escher-bach');
    expect(slugify('***')).toBe('untitled');
    const db = getDb('demo');
    await db.notes.put({ ...(await db.notes.get('n-bst'))!, id: 'dup' });
    const entries = await buildMarkdownEntries(db, NOW);
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(['notes/binary-search-trees.md', 'notes/binary-search-trees-2.md']));
  });

  it('round-trips a JSON backup without secrets and leaves stored keys untouched', async () => {
    const db = getDb('demo');
    const backup = await buildBackup(db, NOW);
    const text = JSON.stringify(backup);
    expect(text).not.toContain('sk-SECRET');
    expect(backup.tables).not.toHaveProperty('secrets');
    const coursesBefore = await db.courses.count();
    await db.courses.clear();
    const check = parseBackup(text);
    expect(check.ok).toBe(true);
    if (check.ok) await restoreBackup(db, check.backup);
    expect(await db.courses.count()).toBe(coursesBefore);
    expect(await db.activity.count()).toBe(backup.tables.activity!.length);
    expect((await db.secrets.get('openai'))?.key).toBe('sk-SECRET-never-exported');
  });

  it('rejects files that are not Razai backups', () => {
    expect(parseBackup('nope')).toEqual({ ok: false, reason: 'The file is not valid JSON.' });
    expect(parseBackup('{"format":"other"}').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ format: 'razai-backup', version: 2, exportedAt: NOW, workspace: 'x', tables: { secrets: [{ provider: 'openai', key: 'x' }] } }))).toEqual({
      ok: false,
      reason: 'The backup contains unknown tables: secrets.',
    });
  });

  it('exports the schedule as an .ics calendar that ical.js parses', async () => {
    const ics = await buildIcs(getDb('demo'), NOW);
    const events = new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
    expect(events.length).toBe(await getDb('demo').blocks.count());
    expect(events.map((e) => e.summary)).toContain('CS220 Midterm Examination');
  });
});
