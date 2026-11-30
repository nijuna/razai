import { useLiveQuery } from 'dexie-react-hooks';
import type { DependencyList } from 'react';
import { useWorkspace } from './WorkspaceContext';
import type { RazaiDB } from './db';

/**
 * Reactive query against the active workspace. Re-runs when the workspace
 * changes or the queried tables change (in this tab or another tab).
 */
export function useDbQuery<T>(query: (db: RazaiDB) => Promise<T> | T, deps: DependencyList = []): T | undefined {
  const { db } = useWorkspace();
  return useLiveQuery(() => query(db), [db, ...deps]);
}
