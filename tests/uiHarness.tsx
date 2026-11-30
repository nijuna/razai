/** Minimal DOM test harness (no extra dependencies): render, wait, click, type. */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Dexie from 'dexie';
import { loadDemoStudent } from '@data/seed/loadDemo';
import { releaseDb } from '@data/workspace';
import { UI_KEYS } from '@app/persist';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export interface Harness {
  container: HTMLDivElement;
  unmount: () => void;
}

export async function render(ui: ReactNode): Promise<Harness> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root;
  await act(async () => {
    root = createRoot(container);
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

export async function flush(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) await act(() => new Promise((r) => setTimeout(r, 15)));
}

/** Poll until `fn` returns a truthy value (IndexedDB live queries resolve asynchronously). */
export async function waitFor<T>(
  fn: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  timeoutMs = 3000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await flush(1);
  }
}

export const byText = (root: ParentNode, selector: string, text: string | RegExp): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(selector)].find((el) =>
    typeof text === 'string' ? el.textContent?.trim() === text : text.test(el.textContent ?? ''),
  );

export async function click(el: Element | undefined | null): Promise<void> {
  if (!el) throw new Error('click: element not found');
  await act(async () => (el as HTMLElement).click());
  await flush(2);
}

/** Set an input's value the way React expects and fire `input`/`change`. */
export async function type(el: Element | undefined | null, value: string): Promise<void> {
  if (!el) throw new Error('type: element not found');
  const input = el as HTMLInputElement;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flush(2);
}

/** Seed the Demo Student and make it the active workspace and tab. */
export async function seedDemo(tab: string, now = new Date().toISOString(), timeZone = 'UTC'): Promise<void> {
  for (const id of ['demo', 'user'] as const) {
    releaseDb(id);
    await Dexie.delete(`razai-${id}`);
  }
  localStorage.clear();
  await loadDemoStudent(now, timeZone);
  localStorage.setItem(UI_KEYS.workspaceId, 'demo');
  localStorage.setItem(UI_KEYS.activeTab, tab);
}
