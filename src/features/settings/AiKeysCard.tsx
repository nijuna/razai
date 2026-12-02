import { useEffect, useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import type { AiProviderId, SecretRecord } from '@core/types';
import { AI_PROVIDERS, DEFAULT_MODELS } from '@shared/api';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { Badge, Button, Card, Field, Input, Select } from '@ui/index';
import { useSettings } from '@features/common/useSettings';

const LABEL: Record<SecretRecord['provider'], string> = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Google Gemini', tmdb: 'TMDb (films and series search)' };
const MODEL_SUGGESTIONS: Record<AiProviderId, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  anthropic: ['claude-3-5-haiku-latest', 'claude-sonnet-4-0'],
  gemini: ['gemini-2.0-flash', 'gemini-2.5-flash'],
};
const mask = (k: string) => (k.length <= 8 ? '••••' : `${k.slice(0, 4)}…${k.slice(-4)}`);

/** BYOK keys: at most one per provider, stored only in this browser's `secrets` store (architecture.md §2). */
export function AiKeysCard() {
  const { repos } = useWorkspace();
  const settings = useSettings();
  const secrets = useDbQuery((d) => d.secrets.toArray());
  const [provider, setProvider] = useState<AiProviderId>('openai');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [tmdbKey, setTmdbKey] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    if (!settings) return;
    if (settings.aiProvider) setProvider(settings.aiProvider);
    setModel(settings.aiModel ?? '');
  }, [settings]);
  if (!settings || !secrets) return null;
  const stored = new Map(secrets.map((s) => [s.provider, s.key]));

  const saveAi = async () => {
    const k = key.trim();
    if (k) await repos.secrets.set({ provider, key: k });
    await repos.settings.save({ ...settings, aiProvider: provider, aiModel: model.trim() || undefined });
    setKey('');
    setSaved(`${LABEL[provider]} is the active provider.`);
  };

  return (
    <Card title="AI provider keys" meta="Optional. Every module works without a key. Keys stay in this browser, are sent only to the Razai proxy for the request, and are never exported.">
      <div className="flex flex-col gap-4">
        <form
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void saveAi();
          }}
        >
          <Field label="Provider">
            {(id) => (
              <Select id={id} value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)}>
                {AI_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {LABEL[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Model" hint={`Default: ${DEFAULT_MODELS[provider]}`}>
            {(id) => (
              <>
                <Input id={id} list={`${id}-models`} value={model} placeholder={DEFAULT_MODELS[provider]} onChange={(e) => setModel(e.target.value)} />
                <datalist id={`${id}-models`}>
                  {MODEL_SUGGESTIONS[provider].map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label={`${LABEL[provider]} API key`} hint={stored.has(provider) ? `Stored: ${mask(stored.get(provider)!)}` : 'Not stored'} className="col-span-2">
            {(id) => <Input id={id} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={stored.has(provider) ? 'Enter a new key to replace it' : 'Paste your key'} />}
          </Field>
          <div className="col-span-2 flex items-center gap-2">
            <Button type="submit" variant="primary" icon={<KeyRound size={14} />} disabled={!key.trim() && !stored.has(provider)}>
              Save and use {LABEL[provider]}
            </Button>
            {saved && <span className="text-xs text-muted">{saved}</span>}
          </div>
        </form>

        <ul className="flex flex-col gap-2 border-t border-line pt-3" aria-label="Stored keys">
          {(['openai', 'anthropic', 'gemini', 'tmdb'] as const).map((p) => (
            <li key={p} className="flex items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2">
                {LABEL[p]}
                {settings.aiProvider === p && stored.has(p) && <Badge tone="gold">Active</Badge>}
              </span>
              {stored.has(p) ? (
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted">{mask(stored.get(p)!)}</span>
                  <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => void repos.secrets.remove(p)} aria-label={`Remove ${LABEL[p]} key`}>
                    Remove key
                  </Button>
                </span>
              ) : (
                <span className="text-xs text-muted">No key</span>
              )}
            </li>
          ))}
        </ul>

        <form
          className="flex items-end gap-2 border-t border-line pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (tmdbKey.trim()) void repos.secrets.set({ provider: 'tmdb', key: tmdbKey.trim() }).then(() => setTmdbKey(''));
          }}
        >
          <Field label="TMDb API key or read access token" hint="Used only for film and series search in Leisure & Recovery." className="flex-1">
            {(id) => <Input id={id} type="password" autoComplete="off" value={tmdbKey} onChange={(e) => setTmdbKey(e.target.value)} />}
          </Field>
          <Button type="submit" disabled={!tmdbKey.trim()}>
            Save TMDb key
          </Button>
        </form>
      </div>
    </Card>
  );
}
