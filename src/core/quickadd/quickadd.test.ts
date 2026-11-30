import { describe, expect, it } from 'vitest';
import { parseQuickAdd, type QuickAddContext } from './index';

// Monday 26 October 2026, 09:00 in Karachi (UTC+5, no DST).
const ctx: QuickAddContext = {
  now: '2026-10-26T04:00:00.000Z',
  timeZone: 'Asia/Karachi',
  courses: [
    { id: 'c-cs201', code: 'CS201' },
    { id: 'c-math210', code: 'MATH 210' },
  ],
};

describe('core/quickadd parseQuickAdd', () => {
  it('P-15: parses course, duration, weight, and a local deadline', () => {
    const r = parseQuickAdd('Finish lab report #CS201 90m !3 thursday 5pm', ctx);
    expect(r.title).toBe('Finish lab report');
    expect(r.courseId).toBe('c-cs201');
    expect(r.durationMin).toBe(90);
    expect(r.weight).toBe(3);
    expect(r.deadline).toBe('2026-10-29T12:00:00.000Z'); // Thursday 17:00 PKT
    expect(r.spans.map((s) => [s.kind, s.text])).toEqual([
      ['course', '#CS201'],
      ['duration', '90m'],
      ['weight', '!3'],
      ['date', 'thursday 5pm'],
    ]);
  });

  it('P-16: text without tokens is returned as the trimmed title', () => {
    for (const text of ['  Read chapter three  ', 'Summarise lecture notes', 'Email the TA about office hours']) {
      const r = parseQuickAdd(text, ctx);
      expect(r.title).toBe(text.trim());
      expect(r.spans).toEqual([]);
    }
  });

  it('P-17: invalid tokens are not consumed', () => {
    const r = parseQuickAdd('Plan !4 essay 0m with # notes', ctx);
    expect(r.weight).toBeUndefined();
    expect(r.durationMin).toBeUndefined();
    expect(r.courseId).toBeUndefined();
    expect(r.unknownCourseTag).toBeUndefined();
    expect(r.title).toBe('Plan !4 essay 0m with # notes');
  });

  it('parses hour-and-minute duration forms', () => {
    expect(parseQuickAdd('Revise 1h30m', ctx).durationMin).toBe(90);
    expect(parseQuickAdd('Revise 1.5h', ctx).durationMin).toBe(90);
    expect(parseQuickAdd('Revise 1h 15m', ctx).durationMin).toBe(75);
    expect(parseQuickAdd('Revise 45min', ctx).durationMin).toBe(45);
    expect(parseQuickAdd('Revise 2 hours', ctx).durationMin).toBe(120);
  });

  it('does not treat a duration as a relative date', () => {
    const r = parseQuickAdd('Problem set 1h', ctx);
    expect(r.durationMin).toBe(60);
    expect(r.deadline).toBeUndefined();
  });

  it('reports an unknown course tag without failing', () => {
    const r = parseQuickAdd('Read paper #PHIL101', ctx);
    expect(r.courseId).toBeUndefined();
    expect(r.unknownCourseTag).toBe('PHIL101');
    expect(r.title).toBe('Read paper');
  });

  it('matches course codes ignoring case and spacing', () => {
    expect(parseQuickAdd('Worksheet #math210', ctx).courseId).toBe('c-math210');
  });

  it('defaults a date without a time to 23:59 local and strips the connector word', () => {
    const r = parseQuickAdd('Read chapter 4 by friday', ctx);
    expect(r.title).toBe('Read chapter 4');
    expect(r.deadline).toBe('2026-10-30T18:59:00.000Z'); // Friday 23:59 PKT
  });

  it('forward-dates a weekday that has already passed this week', () => {
    // "monday 8am" at Monday 09:00 means next Monday.
    expect(parseQuickAdd('Seminar prep monday 8am', ctx).deadline).toBe('2026-11-02T03:00:00.000Z');
  });

  it('interprets wall times in a DST zone on the correct side of the change', () => {
    const ny: QuickAddContext = { ...ctx, now: '2026-10-30T14:00:00.000Z', timeZone: 'America/New_York' };
    // Monday 2 November is after the 1 November fall-back: 09:00 EST = 14:00 UTC.
    expect(parseQuickAdd('Office hours nov 2 9am', ny).deadline).toBe('2026-11-02T14:00:00.000Z');
  });
});

describe('core/quickadd segmentText', () => {
  it('splits text into plain and highlighted segments that reassemble the input', async () => {
    const { segmentText } = await import('./index');
    const text = 'Finish lab report #CS201 90m !3 thursday 5pm';
    const r = parseQuickAdd(text, ctx);
    const segs = segmentText(text, r.spans);
    expect(segs.map((s) => s.text).join('')).toBe(text);
    expect(segs.filter((s) => s.kind).map((s) => s.kind)).toEqual(['course', 'duration', 'weight', 'date']);
    expect(segmentText('plain', [])).toEqual([{ text: 'plain' }]);
  });
});
