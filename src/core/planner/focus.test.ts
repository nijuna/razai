import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  formatClock,
  idleFocusState,
  parseFocusState,
  pause,
  remainingMs,
  resume,
  skipBreak,
  startFocus,
  stop,
  tick,
} from './focus';

const MIN = 60_000;
const T0 = Date.parse('2026-10-26T09:00:00.000Z');

describe('core/planner focus state machine', () => {
  it('P-18: remaining time is correct after a 10-minute timer stall', () => {
    let s = startFocus(idleFocusState('25/5'), T0, 'f1');
    // A few normal ticks, then no ticks for 10 minutes (throttled or sleeping tab).
    for (let i = 1; i <= 5; i++) s = tick(s, T0 + i * 1000).state;
    const after = tick(s, T0 + 5000 + 10 * MIN);
    expect(after.transitions).toEqual([]);
    expect(remainingMs(after.state, T0 + 5000 + 10 * MIN)).toBe(25 * MIN - 5000 - 10 * MIN);
  });

  it('P-18: a stall longer than focus and break completes both, timestamped at their true ends', () => {
    const s = startFocus(idleFocusState('25/5'), T0, 'f1');
    const r = tick(s, T0 + 45 * MIN);
    expect(r.transitions).toEqual([
      { type: 'focusCompleted', sessionId: 'f1', atMs: T0 + 25 * MIN },
      { type: 'breakCompleted', atMs: T0 + 30 * MIN },
    ]);
    expect(r.state.phase).toBe('idle');
  });

  it('P-19: pause and resume preserve remaining time', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 24 * 60 }),
        fc.integer({ min: 1, max: 6 * 60 * 60 }),
        (runSec, pausedSec) => {
          let s = startFocus(idleFocusState('25/5'), T0, 'f1');
          const pauseAt = T0 + runSec * 1000;
          s = pause(s, pauseAt);
          const before = remainingMs(s, pauseAt);
          // While paused, time does not advance and nothing transitions.
          const during = tick(s, pauseAt + pausedSec * 1000);
          expect(during.transitions).toEqual([]);
          expect(remainingMs(during.state, pauseAt + pausedSec * 1000)).toBe(before);
          s = resume(during.state, pauseAt + pausedSec * 1000);
          expect(remainingMs(s, pauseAt + pausedSec * 1000)).toBe(before);
          expect(remainingMs(s, pauseAt + pausedSec * 1000 + 1000)).toBe(before - 1000);
        },
      ),
    );
  });

  it('enters a break of the preset length when focus ends', () => {
    let s = startFocus(idleFocusState('50/10'), T0, 'f2');
    const r = tick(s, T0 + 50 * MIN);
    expect(r.transitions.map((t) => t.type)).toEqual(['focusCompleted']);
    s = r.state;
    expect(s.phase).toBe('break');
    expect(remainingMs(s, T0 + 50 * MIN)).toBe(10 * MIN);
  });

  it('stops and skips without completing focus', () => {
    const s = startFocus(idleFocusState('25/5'), T0, 'f1');
    expect(stop(s).phase).toBe('idle');
    expect(skipBreak(s, T0).transitions).toEqual([]);
    const inBreak = tick(s, T0 + 25 * MIN).state;
    expect(skipBreak(inBreak, T0 + 26 * MIN).state.phase).toBe('idle');
  });

  it('formats the clock and restores persisted state defensively', () => {
    expect(formatClock(25 * MIN)).toBe('25:00');
    expect(formatClock(61_001)).toBe('01:02');
    expect(formatClock(0)).toBe('00:00');
    expect(parseFocusState({ phase: 'bogus' }, '50/10')).toEqual(idleFocusState('50/10'));
    expect(parseFocusState(null, '25/5').phase).toBe('idle');
    const s = startFocus(idleFocusState('25/5'), T0, 'f1');
    expect(parseFocusState(JSON.parse(JSON.stringify(s)), '25/5')).toEqual(s);
  });
});
