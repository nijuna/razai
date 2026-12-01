import { useEffect, useState } from 'react';
import type { Course, Note } from '@core/types';
import { MAX_PDF_BYTES, ERROR_MESSAGES, type ApiError } from '@shared/api';
import { api } from '@data/api';
import { useWorkspace } from '@data/WorkspaceContext';
import { addNoteSource, saveFailedSource, savePdfSource, saveTranscriptSource, saveWebSource, saveYoutubeSource } from '@data/sources';
import { Button, Dialog, ErrorBanner, Field, Input, Select, Tabs, Textarea } from '@ui/index';
import type { ServerStatus } from './useServerStatus';

export type AddMode = 'youtube' | 'pdf' | 'web' | 'note' | 'paste';
const MODES: { key: AddMode; label: string }[] = [
  { key: 'youtube', label: 'YouTube' },
  { key: 'pdf', label: 'PDF' },
  { key: 'web', label: 'Web page' },
  { key: 'note', label: 'Note' },
  { key: 'paste', label: 'Paste transcript' },
];
const NEEDS_SERVER: ReadonlySet<AddMode> = new Set(['youtube', 'pdf', 'web']);

interface Props {
  open: boolean;
  courses: Course[];
  notes: Note[];
  serverStatus: ServerStatus;
  onRecheckServer: () => void;
  onClose: () => void;
  onAdded: (sourceId: string) => void;
}

export function AddSourceDialog({ open, courses, notes, serverStatus, onRecheckServer, onClose, onAdded }: Props) {
  const { db } = useWorkspace();
  const [mode, setMode] = useState<AddMode>('youtube');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [noteId, setNoteId] = useState('');
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | { code: 'CLIENT'; message: string } | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setBusy(false);
    }
  }, [open]);

  const offline = serverStatus === 'offline' && NEEDS_SERVER.has(mode);
  const meta = { ...(title.trim() ? { title: title.trim() } : {}), ...(courseId ? { courseId } : {}) };
  const now = () => new Date().toISOString();

  const finish = (id: string) => {
    setUrl('');
    setTitle('');
    setFile(null);
    setTranscript('');
    onAdded(id);
  };

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode === 'youtube' || mode === 'web') {
        if (!url.trim()) return setError({ code: 'CLIENT', message: 'Enter an address.' });
        const r =
          mode === 'youtube'
            ? await api.youtube(url).then(async (x) => (x.ok ? { ok: true as const, id: (await saveYoutubeSource(db, x.value, meta, now())).id } : x))
            : await api.intakeWeb(url).then(async (x) => (x.ok ? { ok: true as const, id: (await saveWebSource(db, x.value, meta, now())).id } : x));
        if (r.ok) return finish(r.id);
        setError(r.error);
        // Validation errors are not worth keeping; real import failures are listed with an error badge.
        if (r.error.code !== 'INVALID_INPUT' && r.error.code !== 'YOUTUBE_INVALID_URL' && r.error.code !== 'URL_BLOCKED') {
          await saveFailedSource(db, { kind: mode, title: title.trim() || url.trim(), url: url.trim(), ...(courseId ? { courseId } : {}) }, r.error.code, now());
        }
        return;
      }
      if (mode === 'pdf') {
        if (!file) return setError({ code: 'CLIENT', message: 'Choose a PDF file.' });
        if (file.size > MAX_PDF_BYTES) return setError({ code: 'CLIENT', message: ERROR_MESSAGES.TOO_LARGE + ' The limit is 15 MB.' });
        const r = await api.intakePdf(file, file.name);
        if (r.ok) return finish((await savePdfSource(db, r.value, file.name, meta, now())).id);
        setError(r.error);
        if (r.error.code !== 'INVALID_INPUT') await saveFailedSource(db, { kind: 'pdf', title: title.trim() || file.name, ...(courseId ? { courseId } : {}) }, r.error.code, now());
        return;
      }
      if (mode === 'note') {
        const n = notes.find((x) => x.id === noteId);
        if (!n) return setError({ code: 'CLIENT', message: 'Choose a note.' });
        return finish((await addNoteSource(db, n, now())).id);
      }
      if (!transcript.trim()) return setError({ code: 'CLIENT', message: 'Paste the transcript text.' });
      return finish((await saveTranscriptSource(db, transcript, { ...meta, ...(url.trim() ? { url: url.trim() } : {}) }, now())).id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add source"
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} disabled={offline} onClick={() => void submit()}>
            {mode === 'note' ? 'Add note' : mode === 'paste' ? 'Save transcript' : 'Import'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Tabs<AddMode> items={MODES} value={mode} onChange={(m) => (setMode(m), setError(null))} label="Source type" />
        {offline && (
          <ErrorBanner
            action={
              <Button size="sm" onClick={onRecheckServer}>
                Retry
              </Button>
            }
          >
            The Razai server is not reachable, so imports are unavailable. Paste a transcript or add a note instead.
          </ErrorBanner>
        )}
        <form
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {(mode === 'youtube' || mode === 'web' || mode === 'paste') && (
            <Field
              label={mode === 'paste' ? 'YouTube address (optional)' : mode === 'youtube' ? 'YouTube address' : 'Page address'}
              hint={mode === 'paste' ? 'Adds the video player. Timestamps in the text enable timestamp citations.' : mode === 'youtube' ? 'English transcript first, otherwise the default track.' : 'Public http or https pages only.'}
              className="col-span-2"
            >
              {(id) => <Input id={id} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={mode === 'web' ? 'https://…' : 'https://www.youtube.com/watch?v=…'} autoFocus />}
            </Field>
          )}
          {mode === 'pdf' && (
            <Field label="PDF file" hint="Up to 15 MB. Scanned PDFs without a text layer are not supported." className="col-span-2">
              {(id) => <Input id={id} type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
            </Field>
          )}
          {mode === 'note' && (
            <Field label="Note" hint="The Notebook always reads the note's current text." className="col-span-2">
              {(id) => (
                <Select id={id} value={noteId} onChange={(e) => setNoteId(e.target.value)}>
                  <option value="">Choose a note</option>
                  {[...notes].sort((a, b) => a.title.localeCompare(b.title)).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {mode === 'paste' && (
            <Field label="Transcript" className="col-span-2">
              {(id) => <Textarea id={id} rows={8} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder={'0:00 Welcome back\n0:42 The binary search tree property says…'} />}
            </Field>
          )}
          {mode !== 'note' && (
            <>
              <Field label="Title (optional)">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
              <Field label="Course">
                {(id) => (
                  <Select id={id} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                    <option value="">None</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </>
          )}
          <button type="submit" hidden />
        </form>
        {error && (
          <ErrorBanner
            action={
              mode === 'youtube' && error.code === 'YOUTUBE_TRANSCRIPT_UNAVAILABLE' ? (
                <Button size="sm" onClick={() => (setMode('paste'), setError(null))}>
                  Paste transcript
                </Button>
              ) : undefined
            }
          >
            {error.message}
            {error.code !== 'CLIENT' && <span className="ml-2 font-mono text-[11px] text-muted">{error.code}</span>}
          </ErrorBanner>
        )}
      </div>
    </Dialog>
  );
}
