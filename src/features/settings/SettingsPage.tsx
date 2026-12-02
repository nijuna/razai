import { useState } from 'react';
import { Database, RotateCcw, UserRound } from 'lucide-react';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import type { WorkspaceId } from '@data/db';
import { useDemoLoader } from '@app/useDemoLoader';
import { Badge, Button, Card, Dialog, ErrorBanner, cn } from '@ui/index';
import { PlannerSettingsCard } from './PlannerSettingsCard';
import { AiKeysCard } from './AiKeysCard';
import { DataCard } from './DataCard';

const WORKSPACES: { id: WorkspaceId; label: string; description: string }[] = [
  { id: 'user', label: 'My Workspace', description: 'Your own courses, notes, and schedule. Stored in the razai-user database.' },
  { id: 'demo', label: 'Demo Student', description: 'A seeded Computer Science semester. Stored separately in the razai-demo database.' },
];

export default function SettingsPage() {
  const { workspaceId, setWorkspace } = useWorkspace();
  const demo = useDemoLoader();
  const [confirmReset, setConfirmReset] = useState(false);

  const info = useDbQuery(async (db) => {
    const [seededAt, anchor, settings, courses] = await Promise.all([
      db.meta.get('seededAt'),
      db.meta.get('demoAnchorMonday'),
      db.settings.get('settings'),
      db.courses.count(),
    ]);
    return { seededAt: seededAt?.value, anchor: anchor?.value, timeZone: settings?.timeZone, courses };
  });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card title="Workspace" meta="Each workspace is a separate local database. Switching does not modify either one.">
        <div role="radiogroup" aria-label="Active workspace" className="grid gap-3 sm:grid-cols-2">
          {WORKSPACES.map((w) => {
            const selected = w.id === workspaceId;
            const Icon = w.id === 'demo' ? Database : UserRound;
            return (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setWorkspace(w.id)}
                className={cn(
                  'flex flex-col gap-1 rounded-md border px-4 py-3 text-left transition-colors',
                  selected ? 'border-gold bg-gold-soft' : 'border-line hover:border-muted',
                )}
              >
                <span className="flex items-center gap-2 text-ink">
                  <Icon size={16} className={selected ? 'text-gold' : 'text-muted'} aria-hidden />
                  {w.label}
                  {selected && <Badge tone="gold">Active</Badge>}
                </span>
                <span className="text-xs text-muted">{w.description}</span>
              </button>
            );
          })}
        </div>
        <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-xs">
          <dt className="text-muted">Courses</dt>
          <dd className="font-mono">{info?.courses ?? '–'}</dd>
          <dt className="text-muted">Time zone</dt>
          <dd className="font-mono">{info?.timeZone ?? 'Not set'}</dd>
          {info?.seededAt && (
            <>
              <dt className="text-muted">Seeded</dt>
              <dd className="font-mono">{new Date(String(info.seededAt)).toLocaleString()}</dd>
              <dt className="text-muted">Demo anchor week</dt>
              <dd className="font-mono">{String(info.anchor)}</dd>
            </>
          )}
        </dl>
      </Card>

      <PlannerSettingsCard />
      <AiKeysCard />
      <DataCard />

      <Card
        title="Demo Student"
        meta="Loads a Computer Science semester with an overloaded Thursday. No account or API key is required."
        actions={
          <Button variant="primary" busy={demo.busy} icon={<RotateCcw size={14} />} onClick={() => setConfirmReset(true)}>
            {info?.seededAt ? 'Reset Demo' : 'Load Demo Student'}
          </Button>
        }
      >
        <p className="text-sm text-muted">
          Resetting deletes and recreates only the Demo Student database. My Workspace is never changed.
        </p>
        {demo.lastElapsedMs !== null && (
          <p className="mt-2 font-mono text-xs text-muted">Seeded in {Math.round(demo.lastElapsedMs)} ms.</p>
        )}
        {demo.error && (
          <div className="mt-3">
            <ErrorBanner>{demo.error}</ErrorBanner>
          </div>
        )}
      </Card>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset the Demo Student?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmReset(false);
                void demo.load();
              }}
            >
              Reset Demo
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          All changes made inside the Demo Student workspace will be replaced with fresh seed data dated to the current week.
        </p>
      </Dialog>
    </div>
  );
}
