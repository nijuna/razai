/**
 * Lightweight UI state in localStorage. Only three keys are allowed
 * (architecture.md §1, task 1.5): active tab, workspace ID, and panel sizes.
 * Everything else belongs in IndexedDB.
 */
import { useCallback, useState } from 'react';

export const UI_KEYS = {
  activeTab: 'razai.activeTab',
  workspaceId: 'razai.workspaceId',
  panelSizes: 'razai.panelSizes',
} as const;

type UiKey = (typeof UI_KEYS)[keyof typeof UI_KEYS];

function read(key: UiKey): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: UiKey, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in some privacy modes; UI state is non-essential.
  }
}

export function usePersistentString<T extends string>(key: UiKey, fallback: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const v = read(key);
    return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  });
  const set = useCallback(
    (v: T) => {
      write(key, v);
      setValue(v);
    },
    [key],
  );
  return [value, set];
}

/** A named panel size (pixels) inside the `razai.panelSizes` JSON map. */
export function usePanelSize(name: string, fallback: number, min: number, max: number): [number, (px: number) => void] {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  const [size, setSize] = useState<number>(() => {
    try {
      const map = JSON.parse(read(UI_KEYS.panelSizes) ?? '{}') as Record<string, unknown>;
      const v = map[name];
      return typeof v === 'number' && Number.isFinite(v) ? clamp(v) : fallback;
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (px: number) => {
      const next = clamp(px);
      setSize(next);
      let map: Record<string, unknown> = {};
      try {
        map = JSON.parse(read(UI_KEYS.panelSizes) ?? '{}') as Record<string, unknown>;
      } catch {
        map = {};
      }
      write(UI_KEYS.panelSizes, JSON.stringify({ ...map, [name]: next }));
    },
    [name, min, max],
  );
  return [size, set];
}
