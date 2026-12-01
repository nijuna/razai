import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { SyllabusTopic } from '@core/types';
import { useWorkspace } from '@data/WorkspaceContext';
import { deleteTopic } from '@data/curriculum';
import { Badge, Button, Card, Input } from '@ui/index';
import { newId } from '@features/common/time';

interface Props {
  courseId: string;
  topics: SyllabusTopic[];
  gapTopicIds: Set<string>;
}

const parseKeywords = (s: string): string[] => [...new Set(s.split(',').map((k) => k.trim()).filter(Boolean))];

export function TopicChecklist({ courseId, topics, gapTopicIds }: Props) {
  const { repos, db } = useWorkspace();
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [keywordDraft, setKeywordDraft] = useState('');
  const covered = topics.filter((t) => t.covered).length;

  const add = async () => {
    const t = title.trim();
    if (!t) return;
    await repos.topics.put({ id: newId(), courseId, title: t, order: (topics.at(-1)?.order ?? 0) + 1, covered: false, keywords: [] });
    setTitle('');
  };

  return (
    <Card title="Syllabus topics" meta={`${covered} of ${topics.length} covered`}>
      <ul className="flex flex-col">
        {topics.map((t) => (
          <li key={t.id} className="group border-b border-line/60 py-2 last:border-0">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-[var(--color-gold)]"
                checked={t.covered}
                aria-label={`Mark ${t.title} as covered`}
                onChange={(e) => void repos.topics.update(t.id, { covered: e.target.checked })}
              />
              <span className={t.covered ? 'text-ink' : 'text-muted'}>{t.title}</span>
              {gapTopicIds.has(t.id) && <Badge tone="overload">Concept Gap</Badge>}
              <div className="ml-auto flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditing(editing === t.id ? null : t.id);
                    setKeywordDraft(t.keywords.join(', '));
                  }}
                >
                  Keywords
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete ${t.title}`}
                  icon={<Trash2 size={13} />}
                  onClick={() => void deleteTopic(db, t.id, new Date().toISOString())}
                />
              </div>
            </div>
            {editing === t.id ? (
              <form
                className="mt-2 flex gap-2 pl-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  void repos.topics.update(t.id, { keywords: parseKeywords(keywordDraft) });
                  setEditing(null);
                }}
              >
                <Input
                  autoFocus
                  aria-label={`Keywords for ${t.title}`}
                  value={keywordDraft}
                  onChange={(e) => setKeywordDraft(e.target.value)}
                  placeholder="Comma-separated, e.g. hash, collision, load factor"
                />
                <Button type="submit" size="sm">
                  Save
                </Button>
              </form>
            ) : (
              t.keywords.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1 pl-6">
                  {t.keywords.map((k) => (
                    <Badge key={k} mono>
                      {k}
                    </Badge>
                  ))}
                </div>
              )
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Input aria-label="New topic title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a syllabus topic" />
        <Button type="submit" size="sm" icon={<Plus size={14} />} disabled={!title.trim()}>
          Add
        </Button>
      </form>
    </Card>
  );
}
