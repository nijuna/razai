/**
 * RFC 5545 calendar export (design §5.13, requirement V3.4).
 * UTC timestamps, escaped text, and 75-octet line folding with CRLF.
 */
import type { Block, ISO } from '../types';
import { toMs } from '../time';

export const PRODID = '-//Razai//Razai 1.0//EN';
const CRLF = '\r\n';
const MAX_OCTETS = 75;

/** `YYYYMMDDTHHMMSSZ`. */
export function icsDate(instant: ISO | number): string {
  return new Date(toMs(instant)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Escape TEXT values (RFC 5545 §3.3.11). */
export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

const encoder = new TextEncoder();
const octets = (s: string) => encoder.encode(s).length;

/** Fold a content line at 75 octets without splitting a UTF-8 character (RFC 5545 §3.1). */
export function foldLine(line: string): string {
  if (octets(line) <= MAX_OCTETS) return line;
  const parts: string[] = [];
  let cur = '';
  let curOctets = 0;
  let limit = MAX_OCTETS;
  for (const ch of line) {
    const n = octets(ch);
    if (curOctets + n > limit) {
      parts.push(cur);
      cur = '';
      curOctets = 0;
      limit = MAX_OCTETS - 1; // continuation lines start with one space
    }
    cur += ch;
    curOctets += n;
  }
  parts.push(cur);
  return parts.join(`${CRLF} `);
}

export interface IcsOptions {
  calName: string;
  now: ISO;
  prodId?: string;
  /** Optional per-block description (e.g. course and task). */
  describe?: (b: Block) => string | undefined;
  uidDomain?: string;
}

const KIND_CATEGORY: Record<Block['kind'], string> = {
  study: 'STUDY',
  review: 'REVIEW',
  class: 'CLASS',
  exam: 'EXAMINATION',
  leisure: 'RECOVERY',
  break: 'BREAK',
};

export function toICS(blocks: readonly Block[], opts: IcsOptions): string {
  const domain = opts.uidDomain ?? 'razai.app';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${opts.prodId ?? PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(opts.calName)}`];
  const stamp = icsDate(opts.now);
  for (const b of [...blocks].sort((a, c) => toMs(a.start) - toMs(c.start) || (a.id < c.id ? -1 : 1))) {
    if (!(toMs(b.end) > toMs(b.start))) continue;
    lines.push('BEGIN:VEVENT', `UID:${escapeText(b.id)}@${domain}`, `DTSTAMP:${stamp}`, `DTSTART:${icsDate(b.start)}`, `DTEND:${icsDate(b.end)}`);
    lines.push(`SUMMARY:${escapeText(b.title ?? KIND_CATEGORY[b.kind].toLowerCase())}`);
    lines.push(`CATEGORIES:${KIND_CATEGORY[b.kind]}`);
    const desc = opts.describe?.(b);
    if (desc) lines.push(`DESCRIPTION:${escapeText(desc)}`);
    if (b.pinned) lines.push('TRANSP:OPAQUE');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** Reverse of folding and escaping, for tests and imports. */
export function unfold(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, '').split(/\r\n/).filter(Boolean);
}
export function unescapeText(s: string): string {
  return s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}
