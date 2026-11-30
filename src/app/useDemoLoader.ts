import { useCallback, useState } from 'react';
import { useWorkspace } from '@data/WorkspaceContext';
import { detectTimeZone } from '@data/settings';

export interface DemoLoadState {
  busy: boolean;
  error: string | null;
  lastElapsedMs: number | null;
}

/** "Load Demo Student" / "Reset Demo": reseed `razai-demo` and switch to it. */
export function useDemoLoader(onLoaded?: () => void) {
  const { setWorkspace, bumpGeneration } = useWorkspace();
  const [state, setState] = useState<DemoLoadState>({ busy: false, error: null, lastElapsedMs: null });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, busy: true, error: null }));
    try {
      const { loadDemoStudent } = await import('@data/seed/loadDemo');
      const r = await loadDemoStudent(new Date().toISOString(), detectTimeZone());
      setWorkspace('demo');
      bumpGeneration();
      setState({ busy: false, error: null, lastElapsedMs: r.elapsedMs });
      onLoaded?.();
    } catch (err) {
      setState({ busy: false, error: err instanceof Error ? err.message : String(err), lastElapsedMs: null });
    }
  }, [setWorkspace, bumpGeneration, onLoaded]);
  return { ...state, load };
}
