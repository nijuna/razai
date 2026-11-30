/**
 * Focus Timer persistence (task 10). Timer state lives in the `meta` table
 * (not localStorage) so a running session survives reloads.
 */
import type { FocusPreset, FocusSession, ISO } from '@core/types';
import { FOCUS_PRESETS, idleFocusState, parseFocusState, type FocusState } from '@core/planner';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

const TIMER_KEY = 'focusTimer';

export async function loadTimerState(db: RazaiDB, fallbackPreset: FocusPreset): Promise<FocusState> {
  const raw = (await db.meta.get(TIMER_KEY))?.value;
  if (typeof raw !== 'string') return idleFocusState(fallbackPreset);
  try {
    return parseFocusState(JSON.parse(raw), fallbackPreset);
  } catch {
    return idleFocusState(fallbackPreset);
  }
}

export const saveTimerState = (db: RazaiDB, state: FocusState) =>
  write(db, () => db.meta.put({ key: TIMER_KEY, value: JSON.stringify(state) }));

export async function startSession(db: RazaiDB, id: string, preset: FocusPreset, startedAt: ISO): Promise<FocusSession> {
  const d = FOCUS_PRESETS[preset];
  const s: FocusSession = {
    id,
    plannedMin: d.focusMin,
    breakMin: d.breakMin,
    startedAt,
    completed: false,
    createdAt: startedAt,
    updatedAt: startedAt,
  };
  await write(db, () => db.focusSessions.put(s));
  return s;
}

export const completeSession = (db: RazaiDB, id: string, endedAt: ISO) =>
  write(db, () => db.focusSessions.update(id, { completed: true, endedAt, updatedAt: endedAt }));

export const abandonSession = (db: RazaiDB, id: string, endedAt: ISO) =>
  write(db, () => db.focusSessions.update(id, { completed: false, endedAt, updatedAt: endedAt }));

/** Save the Zeigarnik "next micro-step" (one line, trimmed, at most 200 characters). */
export function saveMicroStep(db: RazaiDB, id: string, text: string, at: ISO) {
  const line = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  return write(db, () => db.focusSessions.update(id, { nextMicroStep: line || undefined, updatedAt: at }));
}

/** The most recent session that recorded a next micro-step. */
export async function lastMicroStep(db: RazaiDB): Promise<FocusSession | undefined> {
  const sessions = await db.focusSessions.orderBy('startedAt').reverse().toArray();
  return sessions.find((s) => s.nextMicroStep);
}
