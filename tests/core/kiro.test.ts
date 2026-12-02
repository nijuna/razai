/** `.kiro/` hygiene (Task 32): only specs, steering, hooks, and settings; valid hooks, steering, and MCP config; no secrets. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findKeys } from '../security/keyPatterns';

const KIRO = fileURLToPath(new URL('../../.kiro', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));

describe('.kiro', () => {
  it('contains only specs/, steering/, hooks/, and settings/', () => {
    expect(readdirSync(KIRO).sort()).toEqual(['hooks', 'settings', 'specs', 'steering']);
    expect(readdirSync(join(KIRO, 'specs/razai-core')).sort()).toEqual(['design.md', 'requirements.md', 'tasks.md']);
  });

  it('hooks use the same v1 schema as typecheck-on-save', () => {
    const hooks = readdirSync(join(KIRO, 'hooks'));
    expect(hooks.every((h) => h.endsWith('.kiro.hook'))).toBe(true);
    expect(hooks.length).toBeGreaterThanOrEqual(4);
    for (const h of hooks) {
      const d = JSON.parse(readFileSync(join(KIRO, 'hooks', h), 'utf8'));
      expect(Object.keys(d).sort(), h).toEqual(['description', 'enabled', 'name', 'then', 'version', 'when']);
      expect(d.version).toBe('1');
      expect(typeof d.enabled).toBe('boolean');
      expect(['fileEdited', 'fileCreated', 'fileDeleted', 'userTriggered', 'promptSubmit', 'agentStop']).toContain(d.when.type);
      if (d.when.type.startsWith('file')) expect(Array.isArray(d.when.patterns) && d.when.patterns.length > 0).toBe(true);
      expect(['runCommand', 'askAgent']).toContain(d.then.type);
      if (d.then.type === 'runCommand') expect(typeof d.then.command).toBe('string');
    }
  });

  it('steering files start with valid frontmatter', () => {
    const modes: Record<string, string> = {};
    for (const f of readdirSync(join(KIRO, 'steering'))) {
      const text = readFileSync(join(KIRO, 'steering', f), 'utf8');
      const m = /^---\ninclusion: (always|fileMatch|manual|auto)\n([\s\S]*?)---\n/.exec(text);
      expect(m, f).not.toBeNull();
      modes[f] = m![1]!;
      if (m![1] === 'fileMatch') expect(m![2]).toMatch(/^fileMatchPattern: /m);
    }
    expect(modes).toMatchObject({ 'product.md': 'always', 'architecture.md': 'always', 'testing.md': 'fileMatch', 'browser-qa.md': 'manual' });
  });

  it('configures the Playwright MCP server without secrets', () => {
    const raw = readFileSync(join(KIRO, 'settings/mcp.json'), 'utf8');
    const cfg = JSON.parse(raw) as { mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string> }> };
    expect(cfg.mcpServers.playwright).toMatchObject({ command: 'npx' });
    expect(cfg.mcpServers.playwright!.args).toContain('@playwright/mcp@latest');
    expect(cfg.mcpServers.playwright!.env).toBeUndefined();
    expect(findKeys(raw)).toEqual([]);
  });

  it('holds no credential-shaped strings anywhere', () => {
    for (const f of files(KIRO)) expect(findKeys(readFileSync(f, 'utf8')), f).toEqual([]);
  });
});
