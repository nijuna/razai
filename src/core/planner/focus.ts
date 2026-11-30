/**
 * Focus Timer state machine (design §5.5, requirement V1.4).
 *
 * Remaining time is derived from wall-clock timestamps, not from counting
 * interval ticks, so throttled background tabs and stalled timers stay accurate.
 *
 *   idle ──start──► focus ──(elapsed)──► break ──(elapsed)──► idle
 */
import type { FocusPreset } from '../types';
import { MINUTE_MS } from '../time';

export type FocusPhase = 'idle' | 'focus' | 'break';

export interface FocusDurations {
  focusMin: 25 | 50;
  breakMin: 5 | 10;
}

export const FOCUS_PRESETS: Record<FocusPreset, FocusDurations> = {
  '25/5': { focusMin: 25, breakMin: 5 },
  '50/10': { focusMin: 50, breakMin: 10 },
};

export interface FocusState {
  phase: FocusPhase;
  preset: FocusPreset;
  /** Wall-clock start of the current run segment (after the last resume). */
  segmentStartMs: number | null;
  /** Time accumulated in the current phase before the last pause. */
  elapsedBeforeMs: number;
  paused: boolean;
  /** ID of the FocusSession record for the current focus phase. */
  sessionId: string | null;
  /** When the focus phase started (first start, not resumes). */
  focusStartedMs: number | null;
}

export type FocusTransition =
  | { type: 'focusCompleted'; sessionId: string | null; atMs: number }
  | { type: 'breakCompleted'; atMs: number };

export const idleFocusState = (preset: FocusPreset = '25/5'): FocusState => ({
  phase: 'idle',
  preset,
  segmentStartMs: null,
  elapsedBeforeMs: 0,
  paused: false,
  sessionId: null,
  focusStartedMs: null,
});

export function phaseDurationMs(phase: FocusPhase, preset: FocusPreset): number {
  const d = FOCUS_PRESETS[preset];
  if (phase === 'focus') return d.focusMin * MINUTE_MS;
  if (phase === 'break') return d.breakMin * MINUTE_MS;
  return 0;
}

export function elapsedMs(state: FocusState, nowMs: number): number {
  if (state.phase === 'idle') return 0;
  const running = !state.paused && state.segmentStartMs !== null ? Math.max(0, nowMs - state.segmentStartMs) : 0;
  return state.elapsedBeforeMs + running;
}

export function remainingMs(state: FocusState, nowMs: number): number {
  return Math.max(0, phaseDurationMs(state.phase, state.preset) - elapsedMs(state, nowMs));
}

export function startFocus(state: FocusState, nowMs: number, sessionId: string, preset: FocusPreset = state.preset): FocusState {
  return {
    phase: 'focus',
    preset,
    segmentStartMs: nowMs,
    elapsedBeforeMs: 0,
    paused: false,
    sessionId,
    focusStartedMs: nowMs,
  };
}

export function pause(state: FocusState, nowMs: number): FocusState {
  if (state.phase === 'idle' || state.paused) return state;
  return { ...state, paused: true, elapsedBeforeMs: elapsedMs(state, nowMs), segmentStartMs: null };
}

export function resume(state: FocusState, nowMs: number): FocusState {
  if (state.phase === 'idle' || !state.paused) return state;
  return { ...state, paused: false, segmentStartMs: nowMs };
}

/** Abandon the current phase. A focus phase abandoned early is not completed. */
export function stop(state: FocusState): FocusState {
  return idleFocusState(state.preset);
}

/** Skip the rest of a break. */
export function skipBreak(state: FocusState, nowMs: number): { state: FocusState; transitions: FocusTransition[] } {
  if (state.phase !== 'break') return { state, transitions: [] };
  return { state: idleFocusState(state.preset), transitions: [{ type: 'breakCompleted', atMs: nowMs }] };
}

/**
 * Advance the machine to `nowMs`. Handles any number of elapsed phases in one
 * call (e.g. a laptop that slept through both focus and break).
 */
export function tick(state: FocusState, nowMs: number): { state: FocusState; transitions: FocusTransition[] } {
  const transitions: FocusTransition[] = [];
  let s = state;
  while (s.phase !== 'idle' && !s.paused) {
    const duration = phaseDurationMs(s.phase, s.preset);
    const over = elapsedMs(s, nowMs) - duration;
    if (over < 0) break;
    const endedAt = nowMs - over;
    if (s.phase === 'focus') {
      transitions.push({ type: 'focusCompleted', sessionId: s.sessionId, atMs: endedAt });
      s = { ...s, phase: 'break', segmentStartMs: endedAt, elapsedBeforeMs: 0 };
    } else {
      transitions.push({ type: 'breakCompleted', atMs: endedAt });
      s = idleFocusState(s.preset);
    }
  }
  return { state: s, transitions };
}

/** `mm:ss` for display. */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** Validate state restored from storage; fall back to idle on any mismatch. */
export function parseFocusState(raw: unknown, fallbackPreset: FocusPreset): FocusState {
  if (!raw || typeof raw !== 'object') return idleFocusState(fallbackPreset);
  const r = raw as Partial<FocusState>;
  const phases: FocusPhase[] = ['idle', 'focus', 'break'];
  if (!phases.includes(r.phase as FocusPhase) || !(r.preset === '25/5' || r.preset === '50/10')) {
    return idleFocusState(fallbackPreset);
  }
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    phase: r.phase as FocusPhase,
    preset: r.preset,
    segmentStartMs: num(r.segmentStartMs),
    elapsedBeforeMs: num(r.elapsedBeforeMs) ?? 0,
    paused: r.paused === true,
    sessionId: typeof r.sessionId === 'string' ? r.sessionId : null,
    focusStartedMs: num(r.focusStartedMs),
  };
}
