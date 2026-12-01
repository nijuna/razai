import { useCallback, useEffect, useState } from 'react';
import { api } from '@data/api';

export type ServerStatus = 'checking' | 'online' | 'offline';

/** Health check for the ingestion server. Everything except importing works without it. */
export function useServerStatus(): { status: ServerStatus; recheck: () => void } {
  const [status, setStatus] = useState<ServerStatus>('checking');
  const recheck = useCallback(() => {
    setStatus('checking');
    void api.health().then((r) => setStatus(r.ok ? 'online' : 'offline'));
  }, []);
  useEffect(recheck, [recheck]);
  return { status, recheck };
}
