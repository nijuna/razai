/** Secrets audit (Task 28): no key literals in source, and stored BYOK keys never reach exports or the Activity Log. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { getDb } from '@data/workspace';
import { buildZip } from '@data/export/zip';
import { buildBackup } from '@data/export/backup';
import { buildIcs } from '@data/export/ics';
import { seedDemo } from '../uiHarness';
import { findKeys } from './keyPatterns';

const ROOT = process.cwd();
const walk = (dir: string, re: RegExp): string[] =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((n) => {
        if (n === 'node_modules') return [];
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p, re) : re.test(n) ? [p] : [];
      })
    : [];

// Synthetic keys, assembled at runtime so no credential-shaped literal exists in source
// (secret scanners would otherwise flag this file). The joined values are unchanged.
const FAKE_KEYS = {
  openai: ['sk-', 'proj-', 'ABCDEFGHIJKLMNOP', 'QRSTUVWXYZabcdef', '0123456789'].join(''),
  anthropic: ['sk-', 'ant-', 'api03-', 'ABCDEFGHIJKLMNOP', 'QRSTUVWXYZ012345'].join(''),
  gemini: ['AI', 'za', 'SyA1234567890', 'abcdefghijklmn', 'opqrstuv'].join(''),
  tmdb: ['ey', 'JhbGciOiJIUzI1NiJ9', '.', 'ey', 'JzdWIiOiJ0ZXN0LXRva2VuIn0', '.', 'c2lnbmF0dXJlLXZhbHVl'].join(''),
} as const;

describe('secrets', () => {
  it('the fake keys used here match the detector (self-check)', () => {
    expect(findKeys(Object.values(FAKE_KEYS).join(' '))).toEqual(['OpenAI key', 'Anthropic key', 'Google API key', 'JWT']);
  });

  it('no key literals or .env files in src/, server/, shared/, api/, or the repository root', () => {
    // Test files hold deliberately fake keys; application and server code must hold none.
    const files = ['src', 'server', 'shared', 'api'].flatMap((d) => walk(join(ROOT, d), /\.(ts|tsx|js|json|css|html)$/)).filter((f) => !/\.test\.tsx?$/.test(f) && !f.includes('/test/'));
    const leaks = files.filter((f) => findKeys(readFileSync(f, 'utf8')).length).map((f) => f.slice(ROOT.length + 1));
    expect(leaks).toEqual([]);
    const envFiles = readdirSync(ROOT).filter((n) => /^\.env(\.|$)/.test(n) && n !== '.env.example');
    expect(envFiles).toEqual([]);
    expect(readFileSync(join(ROOT, '.gitignore'), 'utf8')).toMatch(/^\.env$/m);
  });

  describe('with BYOK keys stored', () => {
    beforeEach(async () => {
      await seedDemo('settings', undefined, 'UTC');
      const db = getDb('demo');
      for (const [provider, key] of Object.entries(FAKE_KEYS)) await db.secrets.put({ provider: provider as never, key });
      await db.settings.update('settings', { aiProvider: 'openai' });
    });

    it('keeps keys out of the .zip, JSON backup, .ics, and Activity Log', async () => {
      const db = getDb('demo');
      const now = new Date().toISOString();
      const zip = unzipSync(await buildZip(db, now));
      const texts = [...Object.values(zip).map((f) => strFromU8(f)), JSON.stringify(await buildBackup(db, now)), await buildIcs(db, now), JSON.stringify(await db.activity.toArray())];
      for (const t of texts) {
        expect(findKeys(t)).toEqual([]);
        for (const k of Object.values(FAKE_KEYS)) expect(t).not.toContain(k);
      }
      // The keys are still stored for use.
      expect(await db.secrets.count()).toBe(4);
    });

    it('keeps keys out of localStorage', () => {
      for (let i = 0; i < localStorage.length; i++) {
        const v = localStorage.getItem(localStorage.key(i)!) ?? '';
        expect(findKeys(v)).toEqual([]);
      }
    });
  });
});
