/**
 * Natural-language quick-add parser (design §5.4, requirement V1.3).
 *
 * Tokens:
 *   #CODE        course, matched case-insensitively against course codes
 *   90m 1.5h 1h30m 45min   duration
 *   !1 !2 !3     cognitive weight (1 routine … 3 demanding)
 *   dates/times  via chrono-node, forward-dated, in the workspace time zone
 */
import * as chrono from 'chrono-node';
import type { CognitiveWeight, Course, ID, ISO } from '../types';
import { formatDayKey, offsetMinutes, toISO, toMs, zonedTimeToMs } from '../time';

export type TokenKind = 'course' | 'duration' | 'weight' | 'date';

export interface TokenSpan {
  kind: TokenKind;
  start: number;
  /** Exclusive. */
  end: number;
  text: string;
}

export interface QuickAddResult {
  title: string;
  courseId?: ID;
  durationMin?: number;
  weight?: CognitiveWeight;
  deadline?: ISO;
  /** Set when a `#tag` does not match any course code. */
  unknownCourseTag?: string;
  spans: TokenSpan[];
}

export interface QuickAddContext {
  now: ISO;
  timeZone: string;
  courses: readonly Pick<Course, 'id' | 'code'>[];
}

/** Default local time for a date without a time: end of day. */
export const DEFAULT_DEADLINE_MINUTE = 23 * 60 + 59;
export const MAX_DURATION_MIN = 24 * 60;

const COURSE_RE = /(^|\s)#([A-Za-z][A-Za-z0-9_-]*)(?=\s|$|[.,;!?])/g;
const DURATION_RE = /(^|\s)(?:(\d+(?:\.\d+)?)\s?h(?:rs?|ours?)?(?:\s?(\d{1,2})\s?m(?:in)?)?|(\d+)\s?m(?:in|ins)?)(?=\s|$|[.,;])/gi;
const WEIGHT_RE = /(^|\s)!([1-3])(?=\s|$|[.,;])/g;
const TRAILING_CONNECTOR_RE = /\s+(?:by|on|at|due|before|until)\s*$/i;

const normaliseCode = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function firstMatch(re: RegExp, text: string): RegExpExecArray | null {
  re.lastIndex = 0;
  return re.exec(text);
}

export function parseQuickAdd(text: string, ctx: QuickAddContext): QuickAddResult {
  const spans: TokenSpan[] = [];
  const result: QuickAddResult = { title: '', spans };
  let masked = text;
  const mask = (start: number, end: number): void => {
    masked = masked.slice(0, start) + ' '.repeat(end - start) + masked.slice(end);
  };
  const addSpan = (kind: TokenKind, m: RegExpExecArray): void => {
    const lead = m[1]?.length ?? 0;
    const start = m.index + lead;
    const end = m.index + m[0].length;
    spans.push({ kind, start, end, text: text.slice(start, end) });
    mask(start, end);
  };

  // Course tag.
  const course = firstMatch(COURSE_RE, masked);
  if (course) {
    const tag = course[2]!;
    const match = ctx.courses.find((c) => normaliseCode(c.code) === normaliseCode(tag));
    if (match) result.courseId = match.id;
    else result.unknownCourseTag = tag;
    addSpan('course', course);
  }

  // Duration. The first valid one becomes a span. Every duration-shaped token
  // is hidden from chrono, which would otherwise read "90m" or "0m" as a relative time.
  DURATION_RE.lastIndex = 0;
  const durationMatches = [...masked.matchAll(DURATION_RE)];
  for (const m of durationMatches) {
    const minutes = m[4] !== undefined ? Number(m[4]) : Math.round(Number(m[2]) * 60 + Number(m[3] ?? 0));
    if (result.durationMin === undefined && minutes > 0 && minutes <= MAX_DURATION_MIN) {
      result.durationMin = minutes;
      addSpan('duration', m as RegExpExecArray);
    } else {
      mask(m.index + (m[1]?.length ?? 0), m.index + m[0].length);
    }
  }

  // Weight.
  const weight = firstMatch(WEIGHT_RE, masked);
  if (weight) {
    result.weight = Number(weight[2]) as CognitiveWeight;
    addSpan('weight', weight);
  }

  // Date / time, interpreted as wall-clock time in the workspace zone.
  const nowMs = toMs(ctx.now);
  const parsed = chrono.parse(
    masked,
    { instant: new Date(nowMs), timezone: offsetMinutes(nowMs, ctx.timeZone) },
    { forwardDate: true },
  );
  const date = parsed[0];
  if (date) {
    const c = date.start;
    let ms: number;
    if (c.get('timezoneOffset') !== null) {
      // Relative ("in 2 hours") or explicit zone ("5pm EST"): chrono's instant is exact.
      ms = c.date().getTime();
    } else {
      const day = formatDayKey(c.get('year')!, c.get('month')!, c.get('day')!);
      const minute = c.isCertain('hour') ? c.get('hour')! * 60 + (c.get('minute') ?? 0) : DEFAULT_DEADLINE_MINUTE;
      ms = zonedTimeToMs(day, minute, ctx.timeZone);
    }
    result.deadline = toISO(ms);
    spans.push({ kind: 'date', start: date.index, end: date.index + date.text.length, text: date.text });
  }

  spans.sort((a, b) => a.start - b.start);
  result.title = buildTitle(text, spans);
  return result;
}

function buildTitle(text: string, spans: readonly TokenSpan[]): string {
  if (spans.length === 0) return text.trim();
  let out = '';
  let cursor = 0;
  for (const s of spans) {
    let piece = text.slice(cursor, s.start);
    if (s.kind === 'date') piece = piece.replace(TRAILING_CONNECTOR_RE, ' ');
    out += piece + ' ';
    cursor = s.end;
  }
  out += text.slice(cursor);
  return out.replace(/\s+/g, ' ').trim();
}

export interface TextSegment {
  text: string;
  kind?: TokenKind;
}

/** Split text into plain and token segments for inline highlighting. */
export function segmentText(text: string, spans: readonly TokenSpan[]): TextSegment[] {
  const out: TextSegment[] = [];
  let cursor = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    if (s.start < cursor) continue; // overlapping spans: keep the first
    if (s.start > cursor) out.push({ text: text.slice(cursor, s.start) });
    out.push({ text: text.slice(s.start, s.end), kind: s.kind });
    cursor = s.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor) });
  return out;
}
