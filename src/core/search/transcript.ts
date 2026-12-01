/**
 * Parse a pasted lecture transcript ("Paste transcript", C3). Recognises
 * timestamps at the start of a line (`0:00`, `[01:23]`, `(1:02:03)`), either
 * followed by text or on their own line before it, as YouTube's "Show transcript"
 * panel copies. Without timestamps the text is split into paragraphs; no
 * timestamps are invented.
 */
export interface ParsedTranscript {
  timed: boolean;
  segments: { startSec?: number; text: string }[];
}

const TS_RE = /^\s*[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?(?:\s*[-–—]\s+|\s+|$)(.*)$/;

export function parseTimestamp(ts: string): number {
  return ts.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

export function parseTranscriptText(text: string): ParsedTranscript {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const timedLines = lines.filter((l) => TS_RE.test(l)).length;
  if (timedLines === 0) {
    const segments = text
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((p) => ({ text: p }));
    return { timed: false, segments };
  }
  const segments: { startSec: number; text: string }[] = [];
  for (const line of lines) {
    const m = TS_RE.exec(line);
    if (m) {
      segments.push({ startSec: parseTimestamp(m[1]!), text: m[2]!.trim() });
    } else if (line.trim()) {
      const last = segments.at(-1);
      if (last) last.text = `${last.text} ${line.trim()}`.trim();
      else segments.push({ startSec: 0, text: line.trim() });
    }
  }
  return { timed: true, segments: segments.filter((s) => s.text) };
}
