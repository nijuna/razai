import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { UI_KEYS } from './persist';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const flush = async () => {
  for (let i = 0; i < 10; i++) await act(() => new Promise((r) => setTimeout(r, 10)));
};

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('App shell', () => {
  it('renders the formal module names and the zero-key demo action', async () => {
    await act(async () => root.render(<App />));
    await flush();
    const text = container.textContent ?? '';
    for (const name of [
      'Curriculum & Assessment',
      'Academic Planner & Load Balancer',
      'Source Notebook & Recall Lab',
      'Knowledge Repository & Concept Graph',
      'Leisure & Recovery',
      'Study Assistant',
    ]) {
      expect(text).toContain(name);
    }
    expect(text).toContain('Load Demo Student');
  });

  it('persists the active tab and writes only the allowed localStorage keys', async () => {
    await act(async () => root.render(<App />));
    await flush();
    const settings = [...container.querySelectorAll('nav button')].find((b) => b.textContent === 'Settings')!;
    await act(async () => (settings as HTMLButtonElement).click());
    await flush();
    expect(localStorage.getItem(UI_KEYS.activeTab)).toBe('settings');
    expect(container.textContent).toContain('My Workspace');
    const allowed = new Set<string>(Object.values(UI_KEYS));
    for (let i = 0; i < localStorage.length; i++) expect(allowed).toContain(localStorage.key(i));
  });
});
