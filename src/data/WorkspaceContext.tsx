import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { RazaiDB, WorkspaceId } from './db';
import { createRepositories, type Repositories } from './repositories';
import { getDb, readActiveWorkspace, releaseDb, writeActiveWorkspace } from './workspace';
import { invalidateLocalQueries, tabSync } from './tabSync';
import { emitStorageEvent } from './storageEvents';

interface WorkspaceValue {
  workspaceId: WorkspaceId;
  db: RazaiDB;
  repos: Repositories;
  setWorkspace: (id: WorkspaceId) => void;
  /** Incremented after a database is deleted and recreated, to remount views. */
  generation: number;
  bumpGeneration: () => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [workspaceId, setId] = useState<WorkspaceId>(() => readActiveWorkspace());
  const [generation, setGeneration] = useState(0);
  const setWorkspace = useCallback((id: WorkspaceId) => {
    writeActiveWorkspace(id);
    setId(id);
  }, []);
  const bumpGeneration = useCallback(() => setGeneration((g) => g + 1), []);
  // Multi-tab sync (Task 29): refresh on another tab's writes; reopen after another tab resets the database.
  useEffect(
    () =>
      tabSync().subscribe((m) => {
        if (m.workspaceId !== workspaceId) return;
        if (m.kind === 'mutated') invalidateLocalQueries();
        else {
          releaseDb(m.workspaceId);
          setGeneration((g) => g + 1);
          emitStorageEvent({ type: 'remote-reset', workspaceId: m.workspaceId, reason: m.reason });
        }
      }),
    [workspaceId],
  );
  const value = useMemo<WorkspaceValue>(() => {
    const db = getDb(workspaceId);
    return { workspaceId, db, repos: createRepositories(db), setWorkspace, generation, bumpGeneration };
    // `generation` forces a fresh `getDb` after the demo database is recreated.
  }, [workspaceId, generation, setWorkspace, bumpGeneration]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  return v;
}
