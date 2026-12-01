/**
 * Cross-module navigation (e.g. Concept Graph → note, citation → source).
 * The intent is held in memory only; localStorage keeps just the active tab.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ModuleKey } from './modules';

export type NavIntent =
  | { module: 'knowledge'; noteId: string }
  | { module: 'notebook'; sourceId: string }
  | { module: 'curriculum'; courseId: string };

interface NavValue {
  navigate: (intent: NavIntent) => void;
  intent: NavIntent | null;
  consume: () => void;
}

const Ctx = createContext<NavValue>({ navigate: () => {}, intent: null, consume: () => {} });

export function NavigationProvider({ setActive, children }: { setActive: (m: ModuleKey) => void; children: ReactNode }) {
  const [intent, setIntent] = useState<NavIntent | null>(null);
  const navigate = useCallback(
    (i: NavIntent) => {
      setIntent(i);
      setActive(i.module);
    },
    [setActive],
  );
  const consume = useCallback(() => setIntent(null), []);
  return <Ctx.Provider value={{ navigate, intent, consume }}>{children}</Ctx.Provider>;
}

export const useNavigate = () => useContext(Ctx).navigate;

/** Run `handler` once for an intent addressed to `module`, then clear it. */
export function useNavIntent<M extends NavIntent['module']>(module: M, handler: (i: Extract<NavIntent, { module: M }>) => void): void {
  const { intent, consume } = useContext(Ctx);
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (intent?.module === module) {
      ref.current(intent as Extract<NavIntent, { module: M }>);
      consume();
    }
  }, [intent, module, consume]);
}
