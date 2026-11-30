import { useEffect, useRef } from 'react';

/** Returns a function that runs `fn` after `delayMs` of inactivity. Flushes on unmount. */
export function useDebouncedCallback<A extends unknown[]>(fn: (...args: A) => void, delayMs: number) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<A | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) fnRef.current(...pending.current);
    },
    [],
  );
  return (...args: A) => {
    pending.current = args;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      fnRef.current(...args);
    }, delayMs);
  };
}

/** Like `useDebouncedCallback`, but keeps an independent timer per key. Flushes all on unmount. */
export function useKeyedDebounce<V>(fn: (key: string, value: V) => void, delayMs: number) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; value: V }>());
  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const [key, { timer, value }] of map) {
        clearTimeout(timer);
        fnRef.current(key, value);
      }
      map.clear();
    };
  }, []);
  return (key: string, value: V) => {
    const prev = timers.current.get(key);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      timers.current.delete(key);
      fnRef.current(key, value);
    }, delayMs);
    timers.current.set(key, { timer, value });
  };
}
