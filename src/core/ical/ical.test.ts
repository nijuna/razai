import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import ICAL from 'ical.js';
import type { Block } from '../types';
import { escapeText, foldLine, icsDate, toICS, unescapeText, unfold } from './index';

const T = '2026-01-01T00:00:00.000Z';
const NOW = '2026-10-26T08:00:00.000Z';
const block = (id: string, title: string, start = '2026-10-29T10:00:00.000Z', end = '2026-10-29T11:30:00.000Z', extra: Partial<Block> = {}): Block => ({
  id, kind: 'exam', title, start, end, pinned: true, origin: 'user', createdAt: T, updatedAt: T, ...extra,
});
const enc = new TextEncoder();

describe('core/ical', () => {
  it('serialises a calendar with UTC times, UIDs, and categories', () => {
    const ics = toICS([block('b1', 'CS220 Midterm, Room 4; bring ID')], { calName: 'Razai', now: NOW, describe: () => 'Line one\nLine two' });
    const lines = unfold(ics);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('PRODID:-//Razai//Razai 1.0//EN');
    expect(lines).toContain('UID:b1@razai.app');
    expect(lines).toContain('DTSTAMP:20261026T080000Z');
    expect(lines).toContain('DTSTART:20261029T100000Z');
    expect(lines).toContain('DTEND:20261029T113000Z');
    expect(lines).toContain('SUMMARY:CS220 Midterm\\, Room 4\\; bring ID');
    expect(lines).toContain('CATEGORIES:EXAMINATION');
    expect(lines).toContain('DESCRIPTION:Line one\\nLine two');
    expect(lines.at(-1)).toBe('END:VCALENDAR');
    expect(icsDate('2026-01-02T03:04:05.678Z')).toBe('20260102T030405Z');
  });

  it('skips zero-length blocks', () => {
    expect(toICS([block('z', 'x', NOW, NOW)], { calName: 'c', now: NOW })).not.toContain('BEGIN:VEVENT');
  });

  it('P-43: every line is at most 75 octets and ends in CRLF', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ unit: 'grapheme', maxLength: 300 }), { minLength: 1, maxLength: 5 }), (titles) => {
        const ics = toICS(titles.map((t, i) => block(`b${i}`, t)), { calName: 'Razai — calendar', now: NOW, describe: (b) => `${b.title} ${b.title}` });
        expect(ics.endsWith('\r\n')).toBe(true);
        expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
        for (const line of ics.split('\r\n').slice(0, -1)) expect(enc.encode(line).length).toBeLessThanOrEqual(75);
      }),
    );
  });

  it('P-44: unfolding then unescaping returns the original summary for arbitrary Unicode', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', minLength: 1, maxLength: 200 }), (title) => {
        const lines = unfold(toICS([block('b', title)], { calName: 'c', now: NOW }));
        const summary = lines.find((l) => l.startsWith('SUMMARY:'))!.slice('SUMMARY:'.length);
        expect(unescapeText(summary)).toBe(title.replace(/\r\n|\r/g, '\n'));
      }),
    );
    expect(foldLine('x'.repeat(10))).toBe('x'.repeat(10));
    expect(escapeText('a\\b')).toBe('a\\\\b');
  });

  it('P-45: the output parses with ical.js with the same events', () => {
    const blocks = [
      block('b1', 'Lab 4: BST — insert, delete, successor', '2026-10-29T15:00:00.000Z', '2026-10-29T18:00:00.000Z', { kind: 'study' }),
      block('b2', 'Film: Oppenheimer', '2026-11-01T21:00:00.000Z', '2026-11-01T23:15:00.000Z', { kind: 'leisure' }),
      block('b3', 'Ελληνικά, 日本語; emoji-free “quotes” \\ backslash '.repeat(3)),
    ];
    const comp = new ICAL.Component(ICAL.parse(toICS(blocks, { calName: 'Razai', now: NOW })));
    const events = comp.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
    // Events are written in start order: b3 (10:00), b1 (15:00), b2 (Sunday).
    expect(events.map((e) => [e.uid, e.summary])).toEqual(['b3', 'b1', 'b2'].map((id) => [`${id}@razai.app`, blocks.find((b) => b.id === id)!.title]));
    const e1 = events.find((e) => e.uid === 'b1@razai.app')!;
    expect(e1.startDate.toJSDate().toISOString()).toBe('2026-10-29T15:00:00.000Z');
    expect(e1.endDate.toJSDate().toISOString()).toBe('2026-10-29T18:00:00.000Z');
  });
});
