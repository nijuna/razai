/**
 * Enforces the `src/core/` purity boundary (design §3.1, §12):
 * no framework, persistence, browser globals, or ambient clock.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CORE_DIR = fileURLToPath(new URL('../../src/core', import.meta.url));

const FORBIDDEN_IMPORTS: RegExp[] = [
  /^react(-dom)?(\/.*)?$/,
  /^dexie(-react-hooks)?(\/.*)?$/,
  /^@(data|features|ui|app)(\/.*)?$/,
  /^node:/,
  /^(fs|path|http|https|net|dns|child_process)$/,
];

const FORBIDDEN_CODE: { pattern: RegExp; label: string }[] = [
  { pattern: /\bwindow\./, label: 'window' },
  { pattern: /\bdocument\./, label: 'document' },
  { pattern: /\bindexedDB\b/, label: 'indexedDB' },
  { pattern: /\blocalStorage\b/, label: 'localStorage' },
  { pattern: /\bsessionStorage\b/, label: 'sessionStorage' },
  { pattern: /\bnavigator\./, label: 'navigator' },
  { pattern: /\bfetch\(/, label: 'fetch(' },
  { pattern: /\bDate\.now\(/, label: 'Date.now(' },
  { pattern: /new Date\(\s*\)/, label: 'new Date()' },
  { pattern: /\bMath\.random\(/, label: 'Math.random(' },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
}

const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('src/core boundary', () => {
  const files = walk(CORE_DIR);

  it('finds core source files', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('imports nothing outside pure TypeScript libraries', () => {
    const violations: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const spec = m[1] ?? m[2]!;
        if (FORBIDDEN_IMPORTS.some((re) => re.test(spec))) violations.push(`${relative(CORE_DIR, file)} imports ${spec}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('uses no browser globals, network, ambient clock, or randomness', () => {
    const violations: string[] = [];
    for (const file of files) {
      const src = stripComments(readFileSync(file, 'utf8'));
      for (const { pattern, label } of FORBIDDEN_CODE) {
        if (pattern.test(src)) violations.push(`${relative(CORE_DIR, file)} uses ${label}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
