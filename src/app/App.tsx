import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { RazaiMark } from './RazaiMark';
import { WorkspaceProvider, useWorkspace } from '@data/WorkspaceContext';
import { Badge, Button, ErrorBanner, cn } from '@ui/index';
import { MODULES, MODULE_KEYS, type ModuleKey } from './modules';
import { UI_KEYS, usePanelSize, usePersistentString } from './persist';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { StorageBanners } from './StorageBanners';
import { useDemoLoader } from './useDemoLoader';
import { NavigationProvider } from './navigation';

export function App() {
  return (
    <WorkspaceProvider>
      <Shell />
    </WorkspaceProvider>
  );
}

// The dock is global (it keeps running across modules) but loads in its own chunk.
const FocusDock = lazy(() => import('@features/planner/FocusDock'));
const QuickDrawer = lazy(() => import('@features/assistant/QuickDrawer'));

/** Ctrl+J (the browser's downloads shortcut is overridden) and Ctrl+Shift+K open the Study Assistant (C13). */
export const isDrawerShortcut = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  return (k === 'j' && !e.shiftKey) || (k === 'k' && e.shiftKey);
};

const SIDEBAR = { fallback: 264, min: 200, max: 360 };

function Shell() {
  const [active, setActive] = usePersistentString<ModuleKey>(UI_KEYS.activeTab, 'planner', MODULE_KEYS);
  const [sidebarWidth, setSidebarWidth] = usePanelSize('sidebar', SIDEBAR.fallback, SIDEBAR.min, SIDEBAR.max);
  const { workspaceId, generation } = useWorkspace();
  const goPlanner = useCallback(() => setActive('planner'), [setActive]);
  const demo = useDemoLoader(goPlanner);
  const current = MODULES.find((m) => m.key === active) ?? MODULES[0]!;
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isDrawerShortcut(e)) return;
      e.preventDefault();
      setDrawer((d) => !d);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <NavigationProvider setActive={setActive}>
    <div className="flex h-full">
      {/* Below the md breakpoint the navigation is an icon rail; the resizable width applies from md up. */}
      <nav
        aria-label="Modules"
        style={{ ['--sidebar-w' as string]: `${sidebarWidth}px` }}
        className="flex w-14 shrink-0 flex-col border-r border-line bg-canvas md:w-[var(--sidebar-w)]"
      >
        <div className="flex items-center justify-center gap-2 py-5 md:justify-start md:px-5">
          <RazaiMark className="h-5 w-5 shrink-0 text-gold" />
          <span className="hidden font-serif text-2xl tracking-wide md:inline">Razai</span>
        </div>
        <ul className="flex flex-1 flex-col gap-0.5 px-2">
          {MODULES.map((m) => {
            const Icon = m.icon;
            const selected = m.key === active;
            return (
              <li key={m.key}>
                <button
                  type="button"
                  onClick={() => setActive(m.key)}
                  aria-current={selected ? 'page' : undefined}
                  title={m.label}
                  className={cn(
                    'flex w-full items-center justify-center gap-3 rounded px-3 py-2 text-left text-sm transition-colors md:justify-start',
                    selected ? 'bg-surface text-ink' : 'text-muted hover:bg-surface/60 hover:text-ink',
                  )}
                >
                  <Icon size={16} className={selected ? 'text-gold' : undefined} aria-hidden />
                  <span className="sr-only truncate md:not-sr-only">{m.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="hidden border-t border-line px-5 py-4 text-xs text-muted md:block">
          Local-first. Data stays in this browser.
        </div>
      </nav>
      <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="min-w-0 text-xl md:text-2xl">{current.label}</h1>
            <Badge tone={workspaceId === 'demo' ? 'gold' : 'neutral'}>
              {workspaceId === 'demo' ? 'Demo Student' : 'My Workspace'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {demo.lastElapsedMs !== null && (
              <span className="font-mono text-xs text-muted">Seeded in {Math.round(demo.lastElapsedMs)} ms</span>
            )}
            <Button icon={<MessageSquareText size={14} />} onClick={() => setDrawer(true)} aria-keyshortcuts="Control+J Control+Shift+K" title="Study Assistant (Ctrl+J)">
              Study Assistant
            </Button>
            <Button variant="primary" onClick={demo.load} busy={demo.busy}>
              {workspaceId === 'demo' ? 'Reset Demo' : 'Load Demo Student'}
            </Button>
          </div>
        </header>
        <StorageBanners />
        {demo.error && (
          <div className="px-6 pt-4">
            <ErrorBanner>Demo Student could not be loaded: {demo.error}</ErrorBanner>
          </div>
        )}
        <main className="min-h-0 min-w-0 flex-1 overflow-auto px-4 py-6 md:px-6">
          <RouteErrorBoundary key={`${current.key}:${workspaceId}:${generation}`} moduleLabel={current.label}>
            <Suspense fallback={<p className="text-sm text-muted">Loading module…</p>}>
              <current.Page />
            </Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
      <Suspense fallback={null}>
        <FocusDock key={`${workspaceId}:${generation}`} />
      </Suspense>
      {drawer && (
        <Suspense fallback={null}>
          <QuickDrawer key={`${workspaceId}:${generation}`} onClose={closeDrawer} />
        </Suspense>
      )}
    </div>
    </NavigationProvider>
  );
}

function SidebarResizer({ width, onResize }: { width: number; onResize: (px: number) => void }) {
  const start = useRef<{ x: number; w: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize navigation"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR.min}
      aria-valuemax={SIDEBAR.max}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onResize(width - 16);
        if (e.key === 'ArrowRight') onResize(width + 16);
      }}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, w: width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current) onResize(start.current.w + e.clientX - start.current.x);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      className="hidden w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-gold/30 md:block"
    />
  );
}
