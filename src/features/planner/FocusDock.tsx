import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Coffee, Pause, Play, SkipForward, Square, Timer } from 'lucide-react';
import type { FocusPreset } from '@core/types';
import {
  FOCUS_PRESETS,
  formatClock,
  pause,
  remainingMs,
  resume,
  skipBreak,
  startFocus,
  stop,
  tick,
  type FocusState,
  type FocusTransition,
} from '@core/planner';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { abandonSession, completeSession, lastMicroStep, loadTimerState, saveMicroStep, saveTimerState, startSession } from '@data/focus';
import { Badge, Button, Input, Select, cn } from '@ui/index';
import { dispatch } from '@data/events';
import { toDayKey } from '@core/time';
import { newId } from '@features/common/time';
import { useSettings } from '@features/common/useSettings';

const PHASE_LABEL = { idle: 'Focus timer', focus: 'Focus', break: 'Break' } as const;

/** Focus Timer dock with the Zeigarnik "next micro-step" prompt (task 10, V1.4). */
export default function FocusDock() {
  const { db } = useWorkspace();
  const settings = useSettings();
  const [state, setState] = useState<FocusState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [promptFor, setPromptFor] = useState<string | null>(null);
  const [microStep, setMicroStep] = useState('');
  const [announce, setAnnounce] = useState('');
  const stateRef = useRef<FocusState | null>(null);
  stateRef.current = state;
  const last = useDbQuery((d) => lastMicroStep(d));
  const breaks = useDbQuery(async (d) => {
    const tz = (await d.settings.get('settings'))?.timeZone ?? 'UTC';
    return d.breaks.where('day').equals(toDayKey(Date.now(), tz)).toArray();
  });
  const available = (breaks ?? []).filter((b) => !b.usedAt);

  useEffect(() => {
    if (!settings) return;
    let cancelled = false;
    void loadTimerState(db, settings.focusPreset).then((s) => {
      if (!cancelled) setState(s);
    });
    return () => {
      cancelled = true;
    };
    // Load once per workspace; later preset changes apply to the next session.
  }, [db, settings === undefined]);

  const commit = useCallback(
    (next: FocusState) => {
      setState(next);
      void saveTimerState(db, next);
    },
    [db],
  );

  const handleTransitions = useCallback(
    (ts: FocusTransition[]) => {
      for (const t of ts) {
        if (t.type === 'focusCompleted') {
          if (t.sessionId) {
            const id = t.sessionId;
            // Completed sessions can unlock Recovery Breaks (rule focus.unlockBreak).
            void completeSession(db, id, new Date(t.atMs).toISOString()).then(() => dispatch(db, [{ type: 'FocusSessionCompleted', sessionId: id }]));
            setPromptFor(t.sessionId);
            setMicroStep('');
          }
          setOpen(true);
          setAnnounce('Focus session complete. Break started.');
        } else {
          setAnnounce('Break complete.');
        }
      }
    },
    [db],
  );

  // Wall-clock ticking. Accuracy does not depend on the interval firing on time.
  useEffect(() => {
    if (!state || state.phase === 'idle' || state.paused) return;
    const step = () => {
      const t = Date.now();
      setNow(t);
      const cur = stateRef.current;
      if (!cur) return;
      const r = tick(cur, t);
      if (r.transitions.length) {
        commit(r.state);
        handleTransitions(r.transitions);
      }
    };
    step();
    const id = setInterval(step, 1000);
    document.addEventListener('visibilitychange', step);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', step);
    };
  }, [state, commit, handleTransitions]);

  const remaining = state ? remainingMs(state, now) : 0;
  useEffect(() => {
    if (!state || state.phase === 'idle') {
      document.title = 'Razai';
      return;
    }
    document.title = `${formatClock(remaining)} ${PHASE_LABEL[state.phase]} · Razai`;
  }, [state, remaining]);

  if (!state || !settings) return null;

  const preset: FocusPreset = state.preset;
  const t = () => Date.now();

  const onStart = async () => {
    const id = newId();
    const at = t();
    await startSession(db, id, preset, new Date(at).toISOString());
    setNow(at);
    commit(startFocus(state, at, id, preset));
    setPromptFor(null);
  };
  const onStop = () => {
    if (state.phase === 'focus' && state.sessionId) void abandonSession(db, state.sessionId, new Date().toISOString());
    commit(stop(state));
  };
  const saveStep = async () => {
    if (promptFor) await saveMicroStep(db, promptFor, microStep, new Date().toISOString());
    setPromptFor(null);
  };

  const running = state.phase !== 'idle';
  const d = FOCUS_PRESETS[preset];

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-2">
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {open && (
        <section aria-label="Focus timer" className="w-80 rounded-md border border-line bg-surface p-4 shadow-xl shadow-black/40">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="text-lg">Focus Timer</h2>
            <button type="button" aria-label="Collapse focus timer" className="text-muted hover:text-ink" onClick={() => setOpen(false)}>
              <ChevronDown size={16} />
            </button>
          </header>

          {promptFor ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveStep();
              }}
            >
              <label htmlFor="micro-step" className="text-sm text-ink">
                Session complete. What is the next micro-step?
              </label>
              <p className="text-xs text-muted">One line. It will be shown when the next session starts.</p>
              <Input
                id="micro-step"
                autoFocus
                maxLength={200}
                value={microStep}
                onChange={(e) => setMicroStep(e.target.value)}
                placeholder="Write the base case for the induction proof"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPromptFor(null)}>
                  Skip
                </Button>
                <Button size="sm" variant="primary" type="submit" disabled={!microStep.trim()}>
                  Save micro-step
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <span className={cn('text-xs uppercase tracking-wide', state.phase === 'break' ? 'text-band-light' : 'text-gold')}>
                  {PHASE_LABEL[state.phase]}
                  {state.paused && ' · paused'}
                </span>
                <span className="font-mono text-3xl text-ink" role="timer" aria-label={`${formatClock(running ? remaining : d.focusMin * 60_000)} remaining`}>
                  {formatClock(running ? remaining : d.focusMin * 60_000)}
                </span>
              </div>
              {available.length > 0 && state.phase !== 'focus' && (
                <div className="flex items-center justify-between gap-2 rounded border border-band-light/40 px-2.5 py-2 text-xs" role="status">
                  <span className="flex items-center gap-1.5 text-ink">
                    <Coffee size={13} className="text-band-light" aria-hidden />
                    Recovery Break unlocked: {available[0]!.minutes} min
                    {available.length > 1 && <Badge mono>+{available.length - 1}</Badge>}
                  </span>
                  <Button size="sm" onClick={() => void db.breaks.update(available[0]!.id, { usedAt: new Date().toISOString() })}>
                    Take break
                  </Button>
                </div>
              )}
              {last?.nextMicroStep && state.phase !== 'break' && (
                <p className="rounded border border-line px-2.5 py-2 text-xs text-muted">
                  <span className="block text-[10px] uppercase tracking-wide text-gold">Continue from</span>
                  <span className="text-ink">{last.nextMicroStep}</span>
                </p>
              )}
              {!running && (
                <Select
                  aria-label="Focus preset"
                  value={preset}
                  onChange={(e) => commit({ ...state, preset: e.target.value as FocusPreset })}
                >
                  <option value="25/5">25 min focus / 5 min break</option>
                  <option value="50/10">50 min focus / 10 min break</option>
                </Select>
              )}
              <div className="flex gap-2">
                {!running && (
                  <Button variant="primary" className="flex-1" icon={<Play size={14} />} onClick={() => void onStart()}>
                    Start focus
                  </Button>
                )}
                {running && !state.paused && (
                  <Button className="flex-1" icon={<Pause size={14} />} onClick={() => commit(pause(state, t()))}>
                    Pause
                  </Button>
                )}
                {running && state.paused && (
                  <Button variant="primary" className="flex-1" icon={<Play size={14} />} onClick={() => commit(resume(state, t()))}>
                    Resume
                  </Button>
                )}
                {state.phase === 'break' && (
                  <Button
                    icon={<SkipForward size={14} />}
                    onClick={() => {
                      const r = skipBreak(state, t());
                      commit(r.state);
                      handleTransitions(r.transitions);
                    }}
                  >
                    Skip break
                  </Button>
                )}
                {state.phase === 'focus' && (
                  <Button variant="ghost" icon={<Square size={14} />} onClick={onStop}>
                    Stop
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          'flex items-center gap-2 rounded-full border bg-surface px-3.5 py-2 text-sm shadow-lg shadow-black/40 transition-colors',
          running ? 'border-gold/60 text-ink' : 'border-line text-muted hover:text-ink',
        )}
      >
        <Timer size={15} className={running ? 'text-gold' : undefined} aria-hidden />
        <span>{PHASE_LABEL[state.phase]}</span>
        {running && <span className="font-mono">{formatClock(remaining)}</span>}
        {!running && available.length > 0 && <Coffee size={13} className="text-band-light" aria-label={`${available.length} Recovery Break available`} />}
        {promptFor && !open && <span className="h-2 w-2 rounded-full bg-gold" aria-label="Micro-step prompt waiting" />}
      </button>
    </div>
  );
}

