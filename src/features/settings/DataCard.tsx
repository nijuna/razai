import { useRef, useState } from 'react';
import { Archive, Download, Upload } from 'lucide-react';
import { useWorkspace } from '@data/WorkspaceContext';
import { downloadBlob, fileStamp } from '@data/export/download';
import { Button, Card, Dialog, ErrorBanner } from '@ui/index';
import type { Backup } from '@data/export/backup';

/** Exports and backup (V3.4, C6). Exports never include API keys. */
export function DataCard() {
  const { db, workspaceId, bumpGeneration } = useWorkspace();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ backup: Backup; counts: Record<string, number> } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const now = () => new Date().toISOString();

  const exportZip = async () => {
    setBusy('zip');
    try {
      const { buildZip } = await import('@data/export/zip');
      const t = now();
      downloadBlob(new Uint8Array(await buildZip(db, t)) as Uint8Array<ArrayBuffer>, `razai-workspace-${fileStamp(t)}.zip`, 'application/zip');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };
  const exportJson = async () => {
    setBusy('json');
    try {
      const { buildBackup } = await import('@data/export/backup');
      const t = now();
      downloadBlob(JSON.stringify(await buildBackup(db, t)), `razai-backup-${workspaceId}-${fileStamp(t)}.json`, 'application/json');
    } finally {
      setBusy(null);
    }
  };
  const readFile = async (f: File) => {
    setError(null);
    const { parseBackup } = await import('@data/export/backup');
    const r = parseBackup(await f.text());
    if (r.ok) setPending({ backup: r.backup, counts: r.counts });
    else setError(r.reason);
  };

  return (
    <Card title="Export and backup" meta="Exports and backups cover the active workspace and never include API keys.">
      <div className="flex flex-wrap gap-2">
        <Button icon={<Archive size={14} />} busy={busy === 'zip'} onClick={() => void exportZip()}>
          Export Markdown (.zip)
        </Button>
        <Button icon={<Download size={14} />} busy={busy === 'json'} onClick={() => void exportJson()}>
          Export JSON backup
        </Button>
        <Button icon={<Upload size={14} />} onClick={() => file.current?.click()}>
          Import JSON backup
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Backup file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void readFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {error && (
        <div className="mt-3">
          <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>
        </div>
      )}
      {done && <p className="mt-2 text-xs text-muted">{done}</p>}
      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title="Replace this workspace with the backup?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!pending) return;
                void import('@data/export/backup').then(async ({ restoreBackup }) => {
                  await restoreBackup(db, pending.backup);
                  setPending(null);
                  setDone(`Backup from ${pending.backup.exportedAt} restored.`);
                  bumpGeneration();
                });
              }}
            >
              Replace workspace data
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          All data in the {workspaceId === 'demo' ? 'Demo Student' : 'My Workspace'} database will be replaced. Stored API keys are kept. The backup contains{' '}
          {pending && Object.entries(pending.counts).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${t}`).join(', ')}.
        </p>
      </Dialog>
    </Card>
  );
}
