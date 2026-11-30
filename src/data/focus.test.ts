import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { idleFocusState, startFocus, tick } from '@core/planner';
import { getDb, releaseDb } from './workspace';
import { completeSession, lastMicroStep, loadTimerState, saveMicroStep, saveTimerState, startSession } from './focus';

const T0 = Date.parse('2026-10-26T09:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

describe('focus timer persistence', () => {
  beforeEach(async () => {
    releaseDb('user');
    await Dexie.delete('razai-user');
  });

  it('restores a running timer after reload and completes it with the true end time', async () => {
    const db = getDb('user');
    const s = startFocus(idleFocusState('25/5'), T0, 'f1');
    await startSession(db, 'f1', '25/5', iso(T0));
    await saveTimerState(db, s);

    releaseDb('user'); // simulate a reload
    const db2 = getDb('user');
    const restored = await loadTimerState(db2, '25/5');
    expect(restored).toEqual(s);
    const { transitions } = tick(restored, T0 + 26 * 60_000);
    expect(transitions[0]).toEqual({ type: 'focusCompleted', sessionId: 'f1', atMs: T0 + 25 * 60_000 });
    await completeSession(db2, 'f1', iso(transitions[0]!.atMs));
    expect(await db2.focusSessions.get('f1')).toMatchObject({ completed: true, endedAt: '2026-10-26T09:25:00.000Z' });
  });

  it('saves a one-line micro-step and surfaces the latest one', async () => {
    const db = getDb('user');
    await startSession(db, 'a', '25/5', iso(T0));
    await startSession(db, 'b', '25/5', iso(T0 + 3_600_000));
    await saveMicroStep(db, 'a', 'Older step', iso(T0));
    await saveMicroStep(db, 'b', '  Write the base case\nfor strong induction  ', iso(T0));
    expect((await lastMicroStep(db))?.nextMicroStep).toBe('Write the base case for strong induction');
    await saveMicroStep(db, 'b', '   ', iso(T0));
    expect((await lastMicroStep(db))?.id).toBe('a');
  });

  it('falls back to idle for corrupt stored state', async () => {
    const db = getDb('user');
    await db.meta.put({ key: 'focusTimer', value: '{not json' });
    expect((await loadTimerState(db, '50/10')).preset).toBe('50/10');
  });
});
